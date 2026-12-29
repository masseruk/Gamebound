package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

const (
	settle     = 2 * time.Second // a picture still being written is left until it has been quiet this long
	rescan     = 5 * time.Minute // catches anything the change notifications missed, such as a drive that was asleep
	firstRetry = 30 * time.Second
	lastRetry  = 15 * time.Minute
	maxFile    = 100 << 20
)

var (
	pictures = regexp.MustCompile(`(?i)\.(png|jpe?g|webp|avif)$`)
	steamApp = regexp.MustCompile(`(?i)[\\/]760[\\/]remote[\\/](\d+)[\\/]screenshots(?:[\\/]|$)`)
)

// Seen is what is remembered about a file, so that an unchanged one is not read again.
type Seen struct {
	Size    int64     `json:"size"`
	Mod     time.Time `json:"mod"`
	Refused string    `json:"refused,omitempty"`
}

type Status struct {
	Working  bool
	Waiting  int
	Sent     int
	LastSent time.Time
	Error    string
	NextTry  time.Time
	Refused  []string
	Missing  []string
}

// Syncer is the only part that touches the user's pictures, and it only ever opens them for reading.
type Syncer struct {
	store  *Store
	file   string
	wake   chan struct{}
	mu     sync.Mutex
	seen   map[string]Seen
	status Status
}

func NewSyncer(store *Store, dir string) (*Syncer, error) {
	s := &Syncer{store: store, file: filepath.Join(dir, "sent.json"), wake: make(chan struct{}, 1), seen: map[string]Seen{}}
	// The list only saves work: if it is damaged, the server is asked what it already has.
	if err := readJSON(s.file, &s.seen); err != nil || s.seen == nil {
		s.seen = map[string]Seen{}
	}
	return s, nil
}

func clientFor(c Config) (Client, error) {
	token, err := unprotect(c.Token)
	return Client{Server: c.Server, Token: token, HTTP: httpClient}, err
}

func (s *Syncer) Wake() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}
func (s *Syncer) Status() Status { s.mu.Lock(); defer s.mu.Unlock(); return s.status }
func (s *Syncer) set(fn func(*Status)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fn(&s.status)
}

// Forget makes the next pass consider every picture again: after pairing with a different server, or when asked.
func (s *Syncer) Forget() {
	s.mu.Lock()
	s.seen = map[string]Seen{}
	s.status.Refused = nil
	s.mu.Unlock()
	s.Wake()
}

func (s *Syncer) Run(ctx context.Context) {
	var events chan fsnotify.Event // both stay nil, and so never fire, if notifications are not available
	var problems chan error
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		log.Printf("Change notifications are not available, checking every %s instead: %v", rescan, err)
	} else {
		defer watcher.Close()
		events, problems = watcher.Events, watcher.Errors
	}
	timer, retry := time.NewTimer(0), firstRetry
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case e := <-events:
			if e.Has(fsnotify.Create) || e.Has(fsnotify.Write) || e.Has(fsnotify.Rename) {
				timer.Reset(settle + 100*time.Millisecond)
			}
			continue
		case err := <-problems:
			log.Printf("Change notifications: %v", err)
			continue
		case <-s.wake:
			retry = firstRetry
		case <-timer.C:
		}
		early, err := s.pass(ctx, watcher)
		next := rescan
		switch {
		case errors.Is(err, errRevoked):
		case err != nil:
			next, retry = retry, min(retry*2, lastRetry)
		default:
			if retry = firstRetry; early {
				next = settle + 100*time.Millisecond
			}
		}
		s.set(func(t *Status) {
			t.Working, t.Error, t.NextTry = false, "", time.Time{}
			if err != nil {
				t.Error, t.NextTry = err.Error(), time.Now().Add(next)
				log.Print(err)
			}
		})
		timer.Reset(next)
	}
}

// pass looks through the approved folders once and sends what is new. early means something was still being written.
func (s *Syncer) pass(ctx context.Context, w *fsnotify.Watcher) (early bool, err error) {
	c := s.store.Get()
	follow(w, c)
	if c.Token == "" || c.Paused || len(c.Folders) == 0 {
		s.set(func(t *Status) { t.Waiting = 0 })
		return false, nil
	}
	client, err := clientFor(c)
	if err != nil {
		return false, fmt.Errorf("the saved pairing cannot be read on this Windows account. Pair this PC again: %w", err)
	}
	found, missing, early := s.find(c)
	s.set(func(t *Status) { t.Waiting, t.Missing, t.Working = len(found), missing, len(found) > 0 })
	defer s.save()
	for len(found) > 0 {
		batch := found[:min(len(found), 50)]
		found = found[len(batch):]
		if err := s.send(ctx, client, batch); err != nil {
			return early, err
		}
		if now := s.store.Get(); now.Paused || now.Token != c.Token || len(now.Folders) != len(c.Folders) {
			s.Wake() // the settings changed under this pass, so start again with the new ones
			return early, nil
		}
	}
	return early, nil
}

func (s *Syncer) send(ctx context.Context, client Client, batch []Picture) error {
	ready, hashes := batch[:0:0], []string{}
	for _, p := range batch {
		data, err := os.ReadFile(p.Path)
		if err != nil {
			s.set(func(t *Status) { t.Waiting-- })
			continue // moved, or locked by the game; a later pass picks it up
		}
		sum := sha256.Sum256(data)
		p.Hash = hex.EncodeToString(sum[:])
		ready, hashes = append(ready, p), append(hashes, p.Hash)
	}
	known, err := client.Known(ctx, hashes)
	if err != nil {
		return err
	}
	for _, p := range ready {
		refused := ""
		if !known[p.Hash] {
			data, err := os.ReadFile(p.Path)
			if err != nil {
				s.set(func(t *Status) { t.Waiting-- })
				continue
			}
			sum := sha256.Sum256(data)
			p.Hash = hex.EncodeToString(sum[:])
			if err := client.Upload(ctx, p, data); errors.Is(err, errRefused) {
				refused = strings.TrimPrefix(err.Error(), errRefused.Error()+": ")
			} else if err != nil {
				return err
			}
		}
		s.done(p, refused, known[p.Hash])
	}
	return nil
}

func (s *Syncer) done(p Picture, refused string, already bool) {
	info, err := os.Stat(p.Path)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status.Waiting--
	if err == nil && info.ModTime().Equal(p.Modified) {
		s.seen[p.Path] = Seen{Size: info.Size(), Mod: p.Modified, Refused: refused}
	}
	if refused != "" {
		s.status.Refused = append(s.status.Refused, p.Name+": "+refused)
		if len(s.status.Refused) > 20 {
			s.status.Refused = s.status.Refused[1:]
		}
	} else if !already {
		s.status.Sent++
		s.status.LastSent = time.Now()
	}
}

func (s *Syncer) save() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := writeJSON(s.file, s.seen); err != nil {
		log.Printf("The list of sent pictures could not be saved: %v", err)
	}
}

// walk visits the approved folder without following links, which could lead out of it.
func walk(root string, fn func(path string, d fs.DirEntry)) error {
	if _, err := os.Stat(root); err != nil {
		return err
	}
	return filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if d != nil && d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() && path != root && strings.EqualFold(d.Name(), "thumbnails") {
			return fs.SkipDir // Steam keeps a small copy of every picture here
		}
		fn(path, d)
		return nil
	})
}

func (s *Syncer) find(c Config) (found []Picture, missing []string, early bool) {
	for _, f := range c.Folders {
		err := walk(f.Path, func(path string, d fs.DirEntry) {
			if !d.Type().IsRegular() || !pictures.MatchString(d.Name()) {
				return
			}
			info, err := d.Info()
			if err != nil || info.Size() == 0 || info.Size() > maxFile || (!f.History && info.ModTime().Before(f.AddedAt)) {
				return
			}
			s.mu.Lock()
			seen, ok := s.seen[path]
			s.mu.Unlock()
			if ok && seen.Size == info.Size() && seen.Mod.Equal(info.ModTime()) {
				return
			}
			if age := time.Since(info.ModTime()); age >= 0 && age < settle {
				early = true
				return
			}
			rel, _ := filepath.Rel(filepath.Dir(f.Path), path)
			p := Picture{Path: path, Relative: rel, Name: d.Name(), Modified: info.ModTime()}
			if m := steamApp.FindStringSubmatch(path); m != nil {
				p.AppID = m[1]
			}
			found = append(found, p)
		})
		if err != nil {
			missing = append(missing, f.Path)
		}
	}
	return found, missing, early
}

// follow keeps the change notifications in step with the approved folders and the folders inside them.
func follow(w *fsnotify.Watcher, c Config) {
	if w == nil {
		return
	}
	want := map[string]bool{}
	if c.Token != "" && !c.Paused {
		for _, f := range c.Folders {
			_ = walk(f.Path, func(path string, d fs.DirEntry) {
				if d.IsDir() {
					want[path] = true
				}
			})
		}
	}
	for _, path := range w.WatchList() {
		if !want[path] {
			_ = w.Remove(path)
		}
		delete(want, path)
	}
	for path := range want {
		if err := w.Add(path); err != nil {
			log.Printf("Cannot watch %s: %v", path, err)
		}
	}
}

func summary(c Config, t Status) string {
	switch {
	case c.Token == "":
		return "Not paired yet"
	case c.Paused:
		return "Paused"
	case t.Error != "":
		return "Waiting for the server"
	case len(c.Folders) == 0:
		return "No folders chosen"
	case t.Waiting > 0:
		return fmt.Sprintf("Sending, %d to go", t.Waiting)
	}
	return "Watching for screenshots"
}

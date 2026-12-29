package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// fake stands in for Gamebound. fail, when set, answers instead.
type fake struct {
	mu      sync.Mutex
	got     map[string]url.Values
	uploads int
	fail    func(w http.ResponseWriter, r *http.Request) bool
}

func (f *fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.fail != nil && f.fail(w, r) {
		return
	}
	body, _ := io.ReadAll(r.Body)
	if r.URL.Path != "/api/companion/pair" && r.Header.Get("Authorization") != "Bearer gbd_test" {
		w.WriteHeader(401)
		return
	}
	switch r.URL.Path {
	case "/api/companion/pair":
		_, _ = w.Write([]byte(`{"token":"gbd_test"}`))
	case "/api/companion/check":
		var in struct{ Hashes []string }
		_ = json.Unmarshal(body, &in)
		known := []string{}
		for _, h := range in.Hashes {
			if _, ok := f.got[h]; ok {
				known = append(known, h)
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"known": known})
	case "/api/companion/upload":
		sum := sha256.Sum256(body)
		h := hex.EncodeToString(sum[:])
		if h != r.URL.Query().Get("sha256") {
			w.WriteHeader(422)
			return
		}
		f.uploads++
		f.got[h] = r.URL.Query()
		_, _ = w.Write([]byte(`{"id":"x"}`))
	}
}

func setup(t *testing.T) (*fake, *Store, *Syncer, string) {
	t.Helper()
	f := &fake{got: map[string]url.Values{}}
	server := httptest.NewServer(f)
	t.Cleanup(server.Close)
	dir, shots := t.TempDir(), t.TempDir()
	store, err := OpenStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	kept, err := protect("gbd_test")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Change(func(c *Config) error { c.Server, c.Token = server.URL, kept; return nil }); err != nil {
		t.Fatal(err)
	}
	s, err := NewSyncer(store, dir)
	if err != nil {
		t.Fatal(err)
	}
	return f, store, s, shots
}
func put(t *testing.T, file, content string, age time.Duration) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	at := time.Now().Add(-age)
	if err := os.Chtimes(file, at, at); err != nil {
		t.Fatal(err)
	}
	return file
}
func pass(t *testing.T, s *Syncer) {
	t.Helper()
	if _, err := s.pass(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
}
func add(t *testing.T, store *Store, path string, history bool) {
	t.Helper()
	if err := store.AddFolder(path, history, time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
}

func TestSendsOnlyPicturesFromApprovedFolders(t *testing.T) {
	f, store, s, root := setup(t)
	steam := filepath.Join(root, "userdata", "1", "760", "remote")
	file := put(t, filepath.Join(steam, "620", "screenshots", "20240131203015_1.jpg"), "portal", time.Hour)
	put(t, filepath.Join(steam, "620", "screenshots", "thumbnails", "20240131203015_1.jpg"), "small", time.Hour)
	put(t, filepath.Join(steam, "notes.txt"), "private", time.Hour)
	put(t, filepath.Join(root, "elsewhere", "private.png"), "private", time.Hour)
	add(t, store, steam, true)
	before, _ := os.Stat(file)
	pass(t, s)
	if len(f.got) != 1 {
		t.Fatalf("sent %d pictures, want 1: %v", len(f.got), f.got)
	}
	for _, q := range f.got {
		if q.Get("app") != "620" || q.Get("name") != "20240131203015_1.jpg" || !strings.HasPrefix(q.Get("path"), "remote") {
			t.Errorf("described as %v", q)
		}
	}
	after, err := os.Stat(file)
	if err != nil || !after.ModTime().Equal(before.ModTime()) || after.Size() != before.Size() {
		t.Error("the original was changed")
	}
	pass(t, s)
	if f.uploads != 1 {
		t.Errorf("sent again: %d uploads", f.uploads)
	}
}

func TestLinksDoNotLeadOutOfTheFolder(t *testing.T) {
	f, store, s, root := setup(t)
	put(t, filepath.Join(root, "outside", "a.png"), "a", time.Hour)
	in := filepath.Join(root, "in")
	put(t, filepath.Join(in, "b.png"), "b", time.Hour)
	if os.Symlink(filepath.Join(root, "outside"), filepath.Join(in, "link")) != nil || os.Symlink(filepath.Join(root, "outside", "a.png"), filepath.Join(in, "c.png")) != nil {
		t.Skip("links are not available here")
	}
	add(t, store, in, true)
	pass(t, s)
	if len(f.got) != 1 {
		t.Errorf("sent %d, want 1", len(f.got))
	}
}

func TestHistoryIsAChoice(t *testing.T) {
	f, store, s, root := setup(t)
	put(t, filepath.Join(root, "old.png"), "old", 48*time.Hour)
	put(t, filepath.Join(root, "new.png"), "new", 10*time.Second)
	add(t, store, root, false)
	pass(t, s)
	if len(f.got) != 1 {
		t.Errorf("sent %d, want only the new one", len(f.got))
	}
}

func TestSkipsWhatTheServerHasAndIdenticalCopies(t *testing.T) {
	f, store, s, root := setup(t)
	put(t, filepath.Join(root, "a.png"), "same", time.Hour)
	add(t, store, root, true)
	pass(t, s)
	put(t, filepath.Join(root, "copy.png"), "same", time.Hour)
	pass(t, s)
	s.Forget()
	pass(t, s)
	if f.uploads != 1 {
		t.Errorf("%d uploads, want 1", f.uploads)
	}
}

func TestWaitsForAPictureBeingWritten(t *testing.T) {
	f, store, s, root := setup(t)
	put(t, filepath.Join(root, "a.png"), "half", 0)
	add(t, store, root, true)
	early, err := s.pass(context.Background(), nil)
	if err != nil || !early || f.uploads != 0 {
		t.Errorf("early=%v err=%v uploads=%d", early, err, f.uploads)
	}
}

func TestKeepsTryingAfterAFailureButNotAfterARefusal(t *testing.T) {
	f, store, s, root := setup(t)
	put(t, filepath.Join(root, "a.png"), "a", time.Hour)
	add(t, store, root, true)
	answer := func(code int) func(http.ResponseWriter, *http.Request) bool {
		return func(w http.ResponseWriter, r *http.Request) bool {
			if r.URL.Path != "/api/companion/upload" {
				return false
			}
			w.WriteHeader(code)
			_, _ = w.Write([]byte(`{"error":"That is not a picture."}`))
			return true
		}
	}
	f.fail = answer(500)
	if _, err := s.pass(context.Background(), nil); err == nil {
		t.Error("a server failure went unnoticed")
	}
	f.fail = answer(422)
	pass(t, s)
	if r := s.Status().Refused; len(r) != 1 || !strings.Contains(r[0], "not a picture") {
		t.Errorf("refusals: %v", r)
	}
	f.fail = nil
	pass(t, s)
	if f.uploads != 0 {
		t.Error("a refused picture was sent again although it had not changed")
	}
	s.Forget()
	pass(t, s)
	if f.uploads != 1 {
		t.Error("checking again did not send it")
	}
}

func TestPauseAndRevocation(t *testing.T) {
	f, store, s, root := setup(t)
	put(t, filepath.Join(root, "a.png"), "a", time.Hour)
	add(t, store, root, true)
	_ = store.Change(func(c *Config) error { c.Paused = true; return nil })
	pass(t, s)
	if f.uploads != 0 {
		t.Error("sent while paused")
	}
	_ = store.Change(func(c *Config) error { c.Paused = false; return nil })
	f.fail = func(w http.ResponseWriter, _ *http.Request) bool { w.WriteHeader(401); return true }
	if _, err := s.pass(context.Background(), nil); err != errRevoked {
		t.Errorf("got %v", err)
	}
}

func TestNoticesANewPictureInANewFolder(t *testing.T) {
	f, store, s, root := setup(t)
	add(t, store, root, true)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go s.Run(ctx)
	time.Sleep(300 * time.Millisecond)
	put(t, filepath.Join(root, "620", "screenshots", "a.png"), "a", 0)
	for range 80 {
		time.Sleep(100 * time.Millisecond)
		f.mu.Lock()
		n := f.uploads
		f.mu.Unlock()
		if n == 1 {
			return
		}
	}
	t.Error("the new picture was not sent")
}

func TestRefusesFoldersThatAreTooBroad(t *testing.T) {
	_, store, _, root := setup(t)
	t.Setenv("HOME", filepath.Join(root, "home", "me"))
	t.Setenv("USERPROFILE", filepath.Join(root, "home", "me"))
	put(t, filepath.Join(root, "home", "me", "Pictures", "a.png"), "a", 0)
	for _, bad := range []string{"", "Pictures", filepath.VolumeName(root) + string(filepath.Separator), filepath.Join(root, "home", "me"), filepath.Join(root, "home"), filepath.Join(root, "missing"), filepath.Join(root, "home", "me", "Pictures", "a.png")} {
		if err := store.AddFolder(bad, true, time.Now()); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
	add(t, store, filepath.Join(root, "home", "me", "Pictures"), true)
	if store.AddFolder(filepath.Join(root, "home", "me", "Pictures"), true, time.Now()) == nil {
		t.Error("the same folder was accepted twice")
	}
}

func TestSettingsPageIsForThisUserOnly(t *testing.T) {
	_, store, s, root := setup(t)
	ui := &UI{store: store, sync: s, key: "secret", host: "127.0.0.1:1234"}
	ask := func(method, target, host, cookie, origin, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, target, strings.NewReader(body))
		r.Host = host
		if body != "" {
			r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		}
		if cookie != "" {
			r.AddCookie(&http.Cookie{Name: cookieName, Value: cookie})
		}
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		ui.handler().ServeHTTP(w, r)
		return w
	}
	good := "http://" + ui.host
	if w := ask("GET", "/?key=secret", ui.host, "", "", ""); w.Code != 303 || !strings.Contains(w.Header().Get("Set-Cookie"), "HttpOnly") {
		t.Errorf("key: %d", w.Code)
	}
	for name, w := range map[string]*httptest.ResponseRecorder{
		"no key": ask("GET", "/", ui.host, "", "", ""), "wrong key": ask("GET", "/?key=x", ui.host, "", "", ""), "other name": ask("GET", "/", "evil.example", "secret", "", ""),
		"other site": ask("POST", "/pause", ui.host, "secret", "http://evil.example", "paused=yes"), "no origin": ask("POST", "/pause", ui.host, "secret", "", "paused=yes"),
	} {
		if w.Code != 403 {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if w := ask("GET", "/", ui.host, "secret", "", ""); w.Code != 200 || strings.Contains(w.Body.String(), "gbd_test") {
		t.Errorf("page: %d", w.Code)
	}
	if w := ask("POST", "/folders/add", ui.host, "secret", good, url.Values{"path": {root}, "history": {"on"}}.Encode()); w.Code != 303 || len(store.Get().Folders) != 1 {
		t.Errorf("add folder: %d %v", w.Code, store.Get().Folders)
	}
	if w := ask("POST", "/pause", ui.host, "secret", good, "paused=yes"); w.Code != 303 || !store.Get().Paused {
		t.Errorf("pause: %d", w.Code)
	}
}

func TestServerAddresses(t *testing.T) {
	for in, want := range map[string]string{"192.168.1.20:3000": "http://192.168.1.20:3000", " https://games.example/library ": "https://games.example", "ftp://x": "", "http://me:pw@x": "", "": ""} {
		if got, _ := cleanServer(in); got != want {
			t.Errorf("%q gave %q, want %q", in, got, want)
		}
	}
}

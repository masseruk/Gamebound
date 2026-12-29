package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Folder is a place the user has approved. Nothing outside the approved folders is ever read.
type Folder struct {
	Path string `json:"path"`
	// AddedAt is used only when History is false: older pictures are then left alone.
	AddedAt time.Time `json:"addedAt"`
	History bool      `json:"history"`
}

type Config struct {
	Server  string   `json:"server"`
	Device  string   `json:"device"`
	Token   string   `json:"token"` // protected for this Windows account, see protect_windows.go
	Paused  bool     `json:"paused"`
	Folders []Folder `json:"folders"`
}

// Store keeps the settings on disk. Every read hands out a copy.
type Store struct {
	mu   sync.Mutex
	file string
	c    Config
}

func OpenStore(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	s := &Store{file: filepath.Join(dir, "config.json")}
	if err := readJSON(s.file, &s.c); err != nil {
		return nil, fmt.Errorf("the settings file %s cannot be read: %w", s.file, err)
	}
	return s, nil
}

func (s *Store) Get() Config {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.c
	c.Folders = append([]Folder(nil), s.c.Folders...)
	return c
}

func (s *Store) Change(fn func(*Config) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.c
	next.Folders = append([]Folder(nil), s.c.Folders...)
	if err := fn(&next); err != nil {
		return err
	}
	if err := writeJSON(s.file, next); err != nil {
		return err
	}
	s.c = next
	return nil
}

func (s *Store) AddFolder(input string, history bool, now time.Time) error {
	path, err := checkFolder(input)
	if err != nil {
		return err
	}
	return s.Change(func(c *Config) error {
		for _, f := range c.Folders {
			if samePath(f.Path, path) {
				return errors.New("that folder is already on the list")
			}
			if inside(path, f.Path) || inside(f.Path, path) {
				return fmt.Errorf("that overlaps with %s, which is already on the list", f.Path)
			}
		}
		c.Folders = append(c.Folders, Folder{Path: path, AddedAt: now, History: history})
		return nil
	})
}

func (s *Store) RemoveFolder(path string) error {
	return s.Change(func(c *Config) error {
		kept := c.Folders[:0]
		for _, f := range c.Folders {
			if f.Path != path {
				kept = append(kept, f)
			}
		}
		c.Folders = kept
		return nil
	})
}

// checkFolder refuses anything that would quietly take in far more than screenshots.
func checkFolder(input string) (string, error) {
	input = strings.Trim(strings.TrimSpace(input), `"`)
	if input == "" || !filepath.IsAbs(input) {
		return "", errors.New("enter the full path of a folder")
	}
	path, err := filepath.EvalSymlinks(filepath.Clean(input))
	if err != nil {
		return "", errors.New("that folder does not exist")
	}
	if info, err := os.Stat(path); err != nil || !info.IsDir() {
		return "", errors.New("that is not a folder")
	}
	if filepath.Dir(path) == path {
		return "", errors.New("a whole drive is too broad: choose the folder that holds the screenshots")
	}
	home, err := os.UserHomeDir()
	if full, e := filepath.EvalSymlinks(home); e == nil {
		home = full // Windows may give the short form, such as C:\Users\LONGNA~1
	}
	if err == nil && (samePath(path, home) || inside(home, path)) {
		return "", errors.New("your whole user folder is too broad: choose the folder that holds the screenshots")
	}
	return path, nil
}

func samePath(a, b string) bool { return strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) }

// inside reports whether path lies below parent.
func inside(path, parent string) bool {
	rel, err := filepath.Rel(strings.ToLower(parent), strings.ToLower(path))
	return err == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func readJSON(file string, into any) error {
	data, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(data, into)
}

// writeJSON replaces the file in one step, so a power cut leaves either the old or the new version.
func writeJSON(file string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	tmp := file + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, file)
}

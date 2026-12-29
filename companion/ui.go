package main

import (
	"context"
	"crypto/subtle"
	"embed"
	"errors"
	"html/template"
	"net"
	"net/http"
	"os"
	"strings"
	"time"
)

//go:embed page.html
var pages embed.FS

var page = template.Must(template.New("page.html").Funcs(template.FuncMap{
	"clock": func(t time.Time) string { return t.Local().Format("15:04") },
	"bare":  func(s string) string { return strings.TrimSuffix(s, ".") },
	"when":  func(t time.Time) string { return t.Local().Format("2 January 2006, 15:04") },
}).ParseFS(pages, "page.html"))

// UI is the settings page. It listens on this PC only, and needs the key that the tray icon adds to the address,
// so neither the network nor another website open in the browser can use it.
type UI struct {
	store *Store
	sync  *Syncer
	key   string
	host  string
}

const cookieName = "gamebound_companion"

func (u *UI) Address() string { return "http://" + u.host + "/?key=" + u.key }

func (u *UI) Serve(l net.Listener) error {
	u.host = l.Addr().String()
	return (&http.Server{Handler: u.handler(), ReadHeaderTimeout: 5 * time.Second}).Serve(l)
}

func (u *UI) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", u.show)
	post := func(path string, fn func(*http.Request) (string, error)) {
		mux.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
			done, err := fn(r)
			if err != nil {
				w.WriteHeader(http.StatusBadRequest)
				u.render(w, "", err.Error())
				return
			}
			http.SetCookie(w, &http.Cookie{Name: "done", Value: template.URLQueryEscaper(done), Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: 30})
			http.Redirect(w, r, "/", http.StatusSeeOther)
		})
	}
	post("/pair", u.pair)
	post("/unpair", func(*http.Request) (string, error) {
		return "This PC is no longer connected. Remove it in Gamebound's settings as well.", u.store.Change(func(c *Config) error { c.Token = ""; return nil })
	})
	post("/folders/add", func(r *http.Request) (string, error) {
		return "Folder added.", u.store.AddFolder(r.FormValue("path"), r.FormValue("history") == "on", time.Now())
	})
	post("/folders/remove", func(r *http.Request) (string, error) {
		return "Folder removed. Its pictures were not touched.", u.store.RemoveFolder(r.FormValue("path"))
	})
	post("/pause", func(r *http.Request) (string, error) { return "", u.pause(r.FormValue("paused") == "yes") })
	post("/check", func(*http.Request) (string, error) { u.sync.Forget(); return "Checking every picture again.", nil })
	post("/autostart", func(r *http.Request) (string, error) { return "Saved.", setAutostart(r.FormValue("on") == "on") })

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		// A name that is made to point at this PC would arrive with its own Host header.
		if r.Host != u.host {
			http.Error(w, "Open this page from the tray icon.", http.StatusForbidden)
			return
		}
		if key := r.URL.Query().Get("key"); key != "" && u.matches(key) {
			http.SetCookie(w, &http.Cookie{Name: cookieName, Value: u.key, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		c, err := r.Cookie(cookieName)
		if err != nil || !u.matches(c.Value) || (r.Method == http.MethodPost && r.Header.Get("Origin") != "http://"+u.host) {
			http.Error(w, "Open this page from the tray icon.", http.StatusForbidden)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1<<16)
		mux.ServeHTTP(w, r)
		if r.Method == http.MethodPost {
			u.sync.Wake()
		}
	})
}

func (u *UI) matches(key string) bool {
	return subtle.ConstantTimeCompare([]byte(key), []byte(u.key)) == 1
}

func (u *UI) pause(on bool) error {
	err := u.store.Change(func(c *Config) error { c.Paused = on; return nil })
	u.sync.Wake()
	return err
}

func (u *UI) pair(r *http.Request) (string, error) {
	server, err := cleanServer(r.FormValue("server"))
	if err != nil {
		return "", err
	}
	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" {
		name, _ = os.Hostname()
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	token, err := Client{Server: server, HTTP: httpClient}.Pair(ctx, r.FormValue("code"), name)
	if err != nil {
		return "", err
	}
	kept, err := protect(token)
	if err != nil {
		return "", errors.New("Windows could not store the pairing safely: " + err.Error())
	}
	if err := u.store.Change(func(c *Config) error { c.Server, c.Device, c.Token = server, name, kept; return nil }); err != nil {
		return "", err
	}
	u.sync.Forget()
	return "This PC is paired.", nil
}

func (u *UI) show(w http.ResponseWriter, r *http.Request) {
	done := ""
	if c, err := r.Cookie("done"); err == nil {
		done = strings.ReplaceAll(c.Value, "+", " ")
		if d, err := unescape(done); err == nil {
			done = d
		}
		http.SetCookie(w, &http.Cookie{Name: "done", Path: "/", MaxAge: -1})
	}
	u.render(w, done, "")
}

func (u *UI) render(w http.ResponseWriter, done, problem string) {
	c, host := u.store.Get(), ""
	host, _ = os.Hostname()
	var ideas []string
	for _, path := range suggestions() {
		used := false
		for _, f := range c.Folders {
			used = used || samePath(f.Path, path) || inside(path, f.Path) || inside(f.Path, path)
		}
		if !used {
			ideas = append(ideas, path)
		}
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = page.Execute(w, map[string]any{"C": c, "S": u.sync.Status(), "Paired": c.Token != "", "Ideas": ideas, "Host": host, "Done": done, "Problem": problem, "Autostart": autostart(), "CanAutostart": canAutostart, "Version": version})
}

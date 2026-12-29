package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

var (
	errRevoked = errors.New("this PC is no longer paired. Pair it again with a new code")
	errRefused = errors.New("refused")
)

// Client speaks to Gamebound's companion interface. Its token can add screenshots and do nothing else.
type Client struct {
	Server, Token string
	HTTP          *http.Client
}

var httpClient = &http.Client{Timeout: 3 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
	if len(via) > 3 || req.URL.Host != via[0].URL.Host {
		return errors.New("the server sent the companion to a different address")
	}
	return nil
}}

func cleanServer(input string) (string, error) {
	input = strings.TrimSpace(input)
	if !strings.Contains(input, "://") {
		input = "http://" + input
	}
	u, err := url.Parse(input)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil {
		return "", errors.New("enter the address you use to open Gamebound, such as http://192.168.1.20:3000")
	}
	return u.Scheme + "://" + u.Host, nil
}

func (c Client) call(ctx context.Context, method, path string, body []byte, kind string, into any) error {
	req, err := http.NewRequestWithContext(ctx, method, c.Server+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", kind)
	req.Header.Set("User-Agent", "GameboundCompanion/"+version)
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		var u *url.Error
		if errors.As(err, &u) {
			err = u.Err
		}
		return fmt.Errorf("the server could not be reached: %w", err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return err
	}
	if res.StatusCode == http.StatusOK {
		if json.Unmarshal(data, into) != nil {
			return errors.New("that address answered, but it does not look like Gamebound")
		}
		return nil
	}
	var problem struct {
		Error string `json:"error"`
	}
	_ = json.Unmarshal(data, &problem)
	if problem.Error == "" {
		problem.Error = "the server answered " + res.Status
	}
	switch res.StatusCode {
	case http.StatusUnauthorized:
		return errRevoked
	case http.StatusBadRequest, http.StatusUnprocessableEntity, http.StatusRequestEntityTooLarge:
		return fmt.Errorf("%w: %s", errRefused, problem.Error)
	}
	return errors.New(problem.Error)
}

func (c Client) Pair(ctx context.Context, code, name string) (token string, err error) {
	body, _ := json.Marshal(map[string]string{"code": code, "name": name})
	var out struct {
		Token string `json:"token"`
	}
	if err := c.call(ctx, http.MethodPost, "/api/companion/pair", body, "application/json", &out); err != nil {
		return "", errors.New(strings.TrimPrefix(err.Error(), errRefused.Error()+": "))
	}
	if out.Token == "" {
		return "", errors.New("that address answered, but it does not look like Gamebound")
	}
	return out.Token, nil
}

// Known returns the hashes the server already has, so that those pictures are not sent again.
func (c Client) Known(ctx context.Context, hashes []string) (map[string]bool, error) {
	known := map[string]bool{}
	for len(hashes) > 0 {
		n := min(len(hashes), 500)
		body, _ := json.Marshal(map[string][]string{"hashes": hashes[:n]})
		var out struct {
			Known []string `json:"known"`
		}
		if err := c.call(ctx, http.MethodPost, "/api/companion/check", body, "application/json", &out); err != nil {
			return nil, err
		}
		for _, h := range out.Known {
			known[h] = true
		}
		hashes = hashes[n:]
	}
	return known, nil
}

type Picture struct {
	Path, Relative, Name, Hash, AppID string
	Modified                          time.Time
}

func (c Client) Upload(ctx context.Context, p Picture, data []byte) error {
	q := url.Values{"name": {p.Name}, "sha256": {p.Hash}, "path": {p.Relative}, "modified": {strconv.FormatInt(p.Modified.UnixMilli(), 10)}}
	if p.AppID != "" {
		q.Set("app", p.AppID)
	}
	var out struct {
		ID string `json:"id"`
	}
	return c.call(ctx, http.MethodPost, "/api/companion/upload?"+q.Encode(), data, "application/octet-stream", &out)
}

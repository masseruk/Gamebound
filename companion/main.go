// The Gamebound companion watches the screenshot folders its user has approved and sends new pictures to Gamebound.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

var version = "dev"

func unescape(s string) (string, error) { return url.QueryUnescape(s) }

func main() {
	base, err := os.UserConfigDir()
	if err != nil {
		base = "."
	}
	dir := flag.String("data", filepath.Join(base, "GameboundCompanion"), "folder for settings and the log")
	quiet := flag.Bool("quiet", false, "do not open the settings page when nothing is set up yet")
	flag.Parse()
	if err := run(*dir, *quiet); err != nil {
		log.Print(err)
		fmt.Fprintln(os.Stderr, err)
		tell(err.Error())
		os.Exit(1)
	}
}

func run(dir string, quiet bool) error {
	store, err := OpenStore(dir)
	if err != nil {
		return err
	}
	running := filepath.Join(dir, "running")
	release, first := onlyOne(dir)
	if !first {
		// Starting it again is how people look for a program that hides in the tray, so show them the running one.
		if address, err := os.ReadFile(running); err == nil {
			openBrowser(string(address))
		}
		return nil
	}
	defer release()
	defer openLog(filepath.Join(dir, "companion.log"))()

	syncer, err := NewSyncer(store, dir)
	if err != nil {
		return err
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	key := make([]byte, 24)
	if _, err := rand.Read(key); err != nil {
		return err
	}
	ui := &UI{store: store, sync: syncer, key: hex.EncodeToString(key), host: l.Addr().String()}
	if err := os.WriteFile(running, []byte(ui.Address()), 0o600); err != nil {
		return err
	}
	defer os.Remove(running)
	go func() { log.Print(ui.Serve(l)) }()

	ctx, cancel := context.WithCancel(context.Background())
	stopped := make(chan struct{})
	go func() { syncer.Run(ctx); close(stopped) }()
	log.Printf("Companion %s started", version)
	if c := store.Get(); !quiet && (c.Token == "" || len(c.Folders) == 0) {
		openBrowser(ui.Address())
	}
	tray(ui)
	cancel()
	select { // a picture on its way is given a moment, and is sent again next time if that is not enough
	case <-stopped:
	case <-time.After(3 * time.Second):
	}
	return nil
}

func openLog(file string) func() {
	if info, err := os.Stat(file); err == nil && info.Size() > 1<<20 {
		_ = os.Rename(file, file+".old")
	}
	f, err := os.OpenFile(file, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return func() {}
	}
	log.SetOutput(io.MultiWriter(os.Stderr, f))
	return func() { log.SetOutput(os.Stderr); _ = f.Close() }
}

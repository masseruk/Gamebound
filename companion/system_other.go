//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
)

// On other systems the companion runs in a terminal. This exists for development and testing.
const canAutostart = false

func protect(token string) (string, error)  { return token, nil }
func unprotect(kept string) (string, error) { return kept, nil }
func autostart() bool                       { return false }
func setAutostart(bool) error               { return nil }
func tell(string)                           {}
func openBrowser(address string)            { fmt.Println("Settings:", address) }

func suggestions() []string {
	home, _ := os.UserHomeDir()
	found, _ := filepath.Glob(filepath.Join(home, ".steam/steam/userdata/*/760/remote"))
	return found
}
func onlyOne(dir string) (func(), bool) {
	f, err := os.OpenFile(filepath.Join(dir, "lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil || syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		return nil, false
	}
	return func() { _ = f.Close() }, true
}
func tray(ui *UI) {
	fmt.Println("Settings:", ui.Address())
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
}

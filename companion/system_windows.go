package main

import (
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"time"
	"unsafe"

	_ "embed"

	"fyne.io/systray"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

//go:embed icon.ico
var icon []byte

const canAutostart = true
const runKey, runName = `Software\Microsoft\Windows\CurrentVersion\Run`, "GameboundCompanion"

// protect uses the Windows data protection interface: only this Windows account can read the token back.
func protect(token string) (string, error) {
	b := []byte(token)
	in, out := windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}, windows.DataBlob{}
	if err := windows.CryptProtectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return "", err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return base64.StdEncoding.EncodeToString(unsafe.Slice(out.Data, out.Size)), nil
}
func unprotect(kept string) (string, error) {
	b, err := base64.StdEncoding.DecodeString(kept)
	if err != nil || len(b) == 0 {
		return "", errors.New("the saved token is damaged")
	}
	in, out := windows.DataBlob{Size: uint32(len(b)), Data: &b[0]}, windows.DataBlob{}
	if err := windows.CryptUnprotectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return "", err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return string(unsafe.Slice(out.Data, out.Size)), nil
}

// Starting with Windows is an entry in the user's own part of the registry, which needs no administrator.
func autostart() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	_, _, err = k.GetStringValue(runName)
	return err == nil
}
func setAutostart(on bool) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if !on {
		if err := k.DeleteValue(runName); err != nil && !errors.Is(err, registry.ErrNotExist) {
			return err
		}
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return k.SetStringValue(runName, `"`+exe+`" -quiet`)
}

// suggestions only looks at whether these usual places exist. Nothing is read until the user adds one.
func suggestions() (found []string) {
	var places []string
	if k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Valve\Steam`, registry.QUERY_VALUE); err == nil {
		if steam, _, err := k.GetStringValue("SteamPath"); err == nil {
			accounts, _ := filepath.Glob(filepath.Join(filepath.FromSlash(steam), "userdata", "*", "760", "remote"))
			places = append(places, accounts...)
		}
		k.Close()
	}
	if p, err := windows.KnownFolderPath(windows.FOLDERID_Screenshots, 0); err == nil {
		places = append(places, p)
	}
	if v, err := windows.KnownFolderPath(windows.FOLDERID_Videos, 0); err == nil {
		places = append(places, filepath.Join(v, "Captures"))
	}
	for _, p := range places {
		if info, err := os.Stat(p); err == nil && info.IsDir() {
			found = append(found, p)
		}
	}
	return found
}

func onlyOne(string) (release func(), first bool) {
	name, _ := windows.UTF16PtrFromString(`Local\GameboundCompanion`)
	h, err := windows.CreateMutex(nil, false, name)
	if errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		windows.CloseHandle(h)
		return nil, false
	}
	return func() { windows.CloseHandle(h) }, true
}

func openBrowser(address string) {
	verb, _ := windows.UTF16PtrFromString("open")
	target, err := windows.UTF16PtrFromString(address)
	if err == nil {
		_ = windows.ShellExecute(0, verb, target, nil, nil, windows.SW_SHOWNORMAL)
	}
}

func tell(message string) {
	text, _ := windows.UTF16PtrFromString(message)
	title, _ := windows.UTF16PtrFromString("Gamebound companion")
	_, _ = windows.MessageBox(0, text, title, windows.MB_ICONERROR)
}

func tray(ui *UI) {
	systray.Run(func() {
		systray.SetIcon(icon)
		systray.SetTooltip("Gamebound companion")
		state := systray.AddMenuItem("Starting", "")
		state.Disable()
		systray.AddSeparator()
		open, pause, quit := systray.AddMenuItem("Settings", ""), systray.AddMenuItem("Pause", ""), systray.AddMenuItem("Quit", "")
		systray.SetOnTapped(func() { openBrowser(ui.Address()) })
		go func() {
			tick := time.NewTicker(2 * time.Second)
			defer tick.Stop()
			for {
				c := ui.store.Get()
				state.SetTitle(summary(c, ui.sync.Status()))
				if c.Paused {
					pause.SetTitle("Resume")
				} else {
					pause.SetTitle("Pause")
				}
				select {
				case <-tick.C:
				case <-open.ClickedCh:
					openBrowser(ui.Address())
				case <-pause.ClickedCh:
					_ = ui.pause(!c.Paused)
				case <-quit.ClickedCh:
					systray.Quit()
					return
				}
			}
		}()
	}, func() {})
}

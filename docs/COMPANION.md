# Windows companion

A small tray program that sends new screenshots from your PC to Gamebound. It looks only in folders you add, reads the pictures, and never moves, changes or deletes them. It needs no administrator rights.

## Install

1. Get `GameboundCompanion.exe` from the repository's Releases page. If there is no release yet, build it yourself (below).
2. Put it somewhere it can stay, such as `C:\Users\you\Apps\Gamebound`. There is no installer.
3. Start it. Windows may say it does not know the publisher, because the program is not signed. Compare its checksum with the one on the Releases page if you like (`Get-FileHash GameboundCompanion.exe` in PowerShell), then choose **More info**, **Run anyway**.
4. Your browser opens its settings page. The books icon in the tray opens it again whenever you want. It may be behind the small arrow by the clock.

## Pair it

1. In Gamebound, open **Settings, Screenshots** and choose **Pair a PC**. A code appears that works once, for ten minutes.
2. Type Gamebound's address and the code on the companion's page, and choose **Pair**.

## Choose folders

The companion suggests the usual places if they exist: Steam's screenshot folder for each account on the PC, Windows screenshots, and Game Bar captures. Nothing is read until you choose **Watch this folder**. You can add any other folder by its full path. Whole drives and your whole user folder are refused.

**Send the pictures already in it too** brings in your past screenshots. Without it, only new ones are sent.

Pictures arrive in Gamebound under **Screenshots, Inbox**, with a suggested game. Steam's folders name the game exactly. For other folders the name of the folder, the file, or what you were playing at the time is used. You confirm or correct it.

## Everyday use

| You want to | Do this |
|---|---|
| Stop for a while | Tray icon, **Pause** |
| Start with Windows | Tick it on the settings page |
| Send something again | **Check everything again**. What Gamebound already has is skipped |
| Stop using a PC | Remove it in Gamebound's settings. Its token stops working at once |

If the server is off, the companion waits and tries again, first after half a minute and then less often. Nothing is lost. PNG, JPEG, WebP and AVIF pictures up to the server's limit are sent. HDR captures in JPEG XR are not.

## What it stores

`%APPDATA%\GameboundCompanion` has its settings, a list of what was sent, and a small log. The device token is encrypted for your Windows account. It can only add screenshots, and cannot read your journal or library. The settings page can be reached only from this PC.

To remove it: untick **Start with Windows**, quit it, and delete the program and that folder.

## Build it yourself

With [Go](https://go.dev/dl/) installed, on Windows, Linux or macOS:

```sh
./companion/build.sh
```

The program is written to `companion/dist`. On Windows without a shell, run this in the `companion` folder:

```powershell
go build -trimpath -ldflags "-s -w -H windowsgui" -o dist\GameboundCompanion.exe .
```

## What has been checked

Its tests run on Linux and on a real Windows machine at GitHub, including the encryption of the token. The same program was paired with a real Gamebound server on Linux and sent pictures to it. The tray icon and starting with Windows have not been tried on a desktop yet.

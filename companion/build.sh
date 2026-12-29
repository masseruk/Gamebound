#!/bin/sh
# Builds the Windows program into companion/dist. Works on any system with Go installed.
set -eu
cd "$(dirname "$0")"
VERSION="${1:-$(git describe --tags --always 2>/dev/null || echo dev)}"
mkdir -p dist
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui -X main.version=$VERSION" -o dist/GameboundCompanion.exe .
(cd dist && sha256sum GameboundCompanion.exe > GameboundCompanion.exe.sha256)
ls -l dist

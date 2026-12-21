#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out
stage=$(mktemp -d "$PWD/out/build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/RealIDE.app"
mkdir -p "$app/Contents/MacOS" "$stage/App.iconset"
cp desktop/Info.plist "$app/Contents/"
swiftc -O -target "$(uname -m)-apple-macos14.0" desktop/main.swift -o "$app/Contents/MacOS/RealIDE" &
compiler=$!
node build.js
node desktop/bundle.js "$app/Contents/Resources"
swift desktop/icon.swift "$stage/App.iconset"
iconutil -c icns -o "$app/Contents/Resources/RealIDE.icns" "$stage/App.iconset"
wait "$compiler"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [ -d out/RealIDE.app ]; then mv out/RealIDE.app "$stage/previous.app"; fi
mv "$app" out/RealIDE.app
du -sh out/RealIDE.app

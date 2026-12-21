#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out
stage=$(mktemp -d "$PWD/out/build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/RealIDE.app"
mkdir -p "$app/Contents/MacOS" "$stage/App.iconset"
cp desktop/Info.plist "$app/Contents/"
plutil -replace CFBundleShortVersionString -string "$(node -p 'require("./package.json").version')" "$app/Contents/Info.plist"
swiftc -O -target "$(uname -m)-apple-macos14.0" desktop/main.swift -o "$app/Contents/MacOS/RealIDE" &
compiler=$!
node build.js
node desktop/bundle.js "$app/Contents/Resources"
swift desktop/icon.swift "$stage/App.iconset"
iconutil -c icns -o "$app/Contents/Resources/RealIDE.icns" "$stage/App.iconset"
wait "$compiler"
codesign --verify --strict "$app/Contents/Helpers/node"
if [ -n "${DEVELOPER_ID_APPLICATION:-}" ]; then
  codesign --force --options runtime --timestamp --sign "$DEVELOPER_ID_APPLICATION" --entitlements desktop/node.entitlements "$app/Contents/Helpers/node"
  codesign --force --options runtime --timestamp --sign "$DEVELOPER_ID_APPLICATION" "$app"
else
  codesign --force --options runtime --sign - "$app"
fi
codesign --verify --deep --strict "$app"
if [ -d out/RealIDE.app ]; then mv out/RealIDE.app "$stage/previous.app"; fi
mv "$app" out/RealIDE.app
du -sh out/RealIDE.app

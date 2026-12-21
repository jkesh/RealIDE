#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run desktop
npm run desktop:bench
npm run desktop:check
name="RealIDE-$(node -p 'require("./package.json").version')-macOS-$(uname -m)"
stage=$(mktemp -d "$PWD/out/release.XXXXXX")
trap 'rm -rf "$stage"' EXIT
swift desktop/background.swift "$stage/Background"
uvx --from dmgbuild==2.0.0 dmgbuild -s desktop/dmg.py -Dbackground="$stage/Background.png" RealIDE "$stage/$name.dmg"
if [ -n "${DEVELOPER_ID_APPLICATION:-}" ]; then
  codesign --timestamp --sign "$DEVELOPER_ID_APPLICATION" "$stage/$name.dmg"
fi
hdiutil verify "$stage/$name.dmg"
ditto -c -k --keepParent out/RealIDE.app "$stage/$name.zip"
python3 desktop/check-archives.py "$stage/$name.dmg" "$stage/$name.zip"
(cd "$stage" && shasum -a 256 "$name.dmg" "$name.zip" > "$name.sha256")
mv "$stage/$name."{dmg,zip,sha256} out/
ls -lh out/"$name".*

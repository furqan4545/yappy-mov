#!/bin/zsh
# The app's icon in every size macOS wants, in the rounded shape of Mac icons.
set -euo pipefail
here="${0:A:h}"; t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
swift "$here/icon.swift" "$here/../app/assets/brand/icon.png" "$t/icon.png"
mkdir "$t/AppIcon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$t/icon.png" --out "$t/AppIcon.iconset/icon_${s}x$s.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$t/icon.png" --out "$t/AppIcon.iconset/icon_${s}x$s@2x.png" >/dev/null
done
iconutil -c icns "$t/AppIcon.iconset" -o "$1"

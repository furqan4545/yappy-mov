#!/bin/zsh
# Pictures of every step of the window: mac/preview.sh <folder> [a saved /status]. Nothing appears on the screen.
set -euo pipefail
here="${0:A:h}"; t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; mkdir -p "$1"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
b="$t/Preview.app/Contents"; mkdir -p "$b/MacOS" "$b/Resources"; cp "$here/../brand/toys/yappy.png" "$b/Resources/"
xcrun swiftc -D PREVIEW -parse-as-library -swift-version 5 -target arm64-apple-macos13.0 -o "$b/MacOS/Preview" "$here/Sources/Studio.swift" "$here/Sources/Window.swift" "$here/Sources/Settings.swift" "$here/Sources/Glass.swift" "$here/Sources/Home.swift" "$here/preview.swift"
"$b/MacOS/Preview" "$1" "$here/.build/Yappy.app/Contents/Resources" ${2:+"$2"}

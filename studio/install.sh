#!/bin/bash
# Sets Yappy.mov up on a Mac: the four programs it needs, and the yapperboard command.
# Run it from the folder it is in. Nothing is changed outside Homebrew, npm and ~/.local/bin.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
say() { printf '\n%s\n' "$1"; }

if ! command -v brew >/dev/null; then
  say "Yappy.mov needs Homebrew first: https://brew.sh"
  exit 1
fi
need=()
command -v node >/dev/null || need+=(node)
command -v ffmpeg >/dev/null || need+=(ffmpeg)
command -v whisper-cli >/dev/null || need+=(whisper-cpp)
if [ ${#need[@]} -gt 0 ]; then
  say "Installing ${need[*]}…"
  brew install "${need[@]}"
fi
node -e 'const [a]=process.versions.node.split(".").map(Number); process.exit(a>=25?0:1)' || { say "Node $(node -v) is too old. Run: brew upgrade node"; exit 1; }
if ! command -v hyperframes >/dev/null; then
  say "Installing the video renderer…"
  npm install -g hyperframes@0.10.7
fi
(cd "$here" && npm install --omit=dev --no-audit --no-fund --silent)
hyperframes browser ensure >/dev/null 2>&1 || true
mkdir -p "$HOME/.local/bin"
ln -sf "$here/bin/yapperboard" "$HOME/.local/bin/yapperboard"

say "Checking…"
"$here/bin/yapperboard" check || true
case ":$PATH:" in
  *":$HOME/.local/bin:"*) say "Done. Run: yapperboard" ;;
  *) say "Done. Run: $HOME/.local/bin/yapperboard" ;;
esac

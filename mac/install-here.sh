#!/bin/zsh
# Puts the app that build.sh made onto this Mac, in the place of the one that is there. The old one is kept in mac/.build/previous.
# Another one can be named: the signed one inside the disk image, for example.
# First the new one has to prove that it starts, in a folder of its own. And never while a video is being made.
set -euo pipefail
here="${0:A:h}"; new="${1:-$here/.build/Yappy.app}"; prev="$here/.build/previous"; now=/Applications/Yappy.app
codesign --verify --deep --strict "$new"

try=$(mktemp -d); port=18891; c="$new/Contents"
( sleep 40 | env -i HOME="$HOME" USER="$USER" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 PATH="$c/Helpers:$c/Resources/tools:/usr/bin:/bin:/usr/sbin:/sbin" YAPPERBOARD_HOME="$try" YAPPERBOARD_PORT=$port YAPPERBOARD_TUNNEL=0 \
  "$c/Helpers/node" --disable-warning=ExperimentalWarning "$c/Resources/studio/src/cli.ts" app > "$try.log" 2>&1 ) &
ok=""
for i in {1..30}; do
  sleep 0.5
  [[ -s "$try/.pagekey" ]] || continue
  s="$(curl -s -m 3 "http://127.0.0.1:$port/status?k=$(cat "$try/.pagekey")" || true)"
  [[ "$s" == *'"brain":{'* && "$s" == *'"parts":[{'* ]] && { ok=1; break; }
done
pkill -f "YAPPERBOARD_PORT=$port" 2>/dev/null || true
lsof -ti "tcp:$port" -sTCP:LISTEN | xargs -r kill 2>/dev/null || true
[[ -n "$ok" ]] || { echo "the new app doesn't start, so the old one stays:"; tail -12 "$try.log"; exit 1; }
echo "the new one starts"

key="$(cat "$HOME/.yapperboard/.pagekey" 2>/dev/null || true)"
busy="$(curl -s -m 3 "http://127.0.0.1:18830/status?k=$key" | python3 -c "import json,sys; print(sum(v['state'] not in ('done','failed','cancelled') for v in json.load(sys.stdin)['videos']))" 2>/dev/null || echo 0)"
[[ "$busy" == 0 ]] || { echo "a video is being made: not now"; exit 1; }
if [[ -d "$now" ]]; then
  old="$(defaults read "$now/Contents/Info" CFBundleShortVersionString)"; to="$prev/Yappy-$old.app"
  [[ ! -e "$to" ]] || to="$prev/Yappy-$old-$(date +%H%M%S).app"
  osascript -e 'tell application id "com.yapperboard.mac" to quit' || true
  for i in {1..20}; do pgrep -f "$now/Contents/MacOS/Yappy" >/dev/null || break; sleep 0.5; done
  mkdir -p "$prev"; mv "$now" "$to"
fi
ditto "$new" "$now"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$now"
open "$now"
for i in {1..90}; do
  s="$(curl -s -m 2 "http://127.0.0.1:18830/status?k=$(cat "$HOME/.yapperboard/.pagekey")" || true)"
  [[ "$s" == *'"tunnel":"http'* ]] && break
  sleep 1
done
[[ "$s" == *'"tunnel":"http'* ]] || { echo "it runs, but the way from outside isn't open yet"; exit 1; }
echo "installed: $(defaults read "$now/Contents/Info" CFBundleShortVersionString)"

#!/bin/zsh
# Makes the download for everybody: Yappy.dmg, signed with our Developer ID and checked by Apple. Publishes nothing.
#   VERSION=1.0.0 BUILD_NUMBER=1 mac/release.sh
# Xcode signs and sends it (its Apple account, team below), so this Mac must be unlocked. Needs a few minutes.
set -euo pipefail
here="${0:A:h}"; team=37P86CG9SS; id=com.yapperboard.mac
export VERSION="${VERSION:-1.0.0}" BUILD_NUMBER="${BUILD_NUMBER:-1}" DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
work=$(mktemp -d); out="$here/.build"; tmp=$(getconf DARWIN_USER_TEMP_DIR)
touch "$work/.started"
# Xcode writes the account's session into its logs: gone as soon as we are.
tidy() { find "$tmp" -maxdepth 1 \( -name 'Yappy_*.xcdistributionlogs' -o -name 'XcodeDistPipeline.~~~*' \) -newer "$work/.started" -exec rm -rf {} + 2>/dev/null; rm -rf "$work"; }
trap tidy EXIT
die() { print -u2 -- "release: $*"; exit 1 }
ioreg -n Root -d1 -a 2>/dev/null | grep -A1 CGSSessionScreenIsLocked | grep -q '<true/>' && die "this Mac is locked. Unlock it: Xcode reads its account only then"
caffeinate -d -i -w $$ &!

[[ "${1:-}" == --built ]] || "$here/build.sh"
archive="$work/Yappy.xcarchive"; mkdir -p "$archive/Products/Applications"
ditto "$out/Yappy.app" "$archive/Products/Applications/Yappy.app"
cat > "$archive/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>ApplicationProperties</key><dict>
    <key>ApplicationPath</key><string>Applications/Yappy.app</string><key>CFBundleIdentifier</key><string>$id</string>
    <key>CFBundleShortVersionString</key><string>$VERSION</string><key>CFBundleVersion</key><string>$BUILD_NUMBER</string>
    <key>SigningIdentity</key><string>-</string><key>Team</key><string>$team</string></dict>
  <key>ArchiveVersion</key><integer>2</integer><key>CreationDate</key><date>$(date -u +%Y-%m-%dT%H:%M:%SZ)</date>
  <key>Name</key><string>Yappy</string><key>SchemeName</key><string>Yappy</string>
</dict></plist>
P
cat > "$work/options.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>developer-id</string><key>signingStyle</key><string>automatic</string><key>teamID</key><string>$team</string><key>destination</key><string>upload</string></dict></plist>
P
xcode() { local log=$1; shift; "$DEVELOPER_DIR/usr/bin/xcodebuild" "$@" > "$log" 2>&1; }
said() { grep -v -e xcdistributionlogs -e '^[[:space:]]*$' "$1" | tail -8 | cut -c1-300; }
echo "Signing, and sending it to Apple's check…"
xcode "$work/up.log" -exportArchive -archivePath "$archive" -exportOptionsPlist "$work/options.plist" -exportPath "$work/up" -allowProvisioningUpdates || { said "$work/up.log" >&2; die "Xcode couldn't sign or send it"; }
for k in {1..120}; do
  rm -rf "$work/ok"
  if xcode "$work/poll.log" -exportNotarizedApp -archivePath "$archive" -exportPath "$work/ok" && [[ -d "$work/ok/Yappy.app" ]]; then break; fi
  if grep -qiE 'notarization failed|was not notarized|rejected|status: *invalid' "$work/poll.log"; then
    said "$work/poll.log" >&2; find "$archive" -iname '*notarization*log*.json' -exec cp {} "$out/" \; 2>/dev/null; die "Apple didn't accept it. Its reasons are in mac/.build"
  fi
  [[ $k == 120 ]] && die "Apple is still not done after an hour"
  sleep 20
done
app="$work/ok/Yappy.app"; xattr -cr "$app"

echo "Checking what came back…"
n=0
for f in "$app"/Contents/**/*(.N); do
  [[ "$(file -b "$f")" == *Mach-O* ]] || continue
  d=$(codesign -dvv "$f" 2>&1); print -r -- "$d" | grep -q "^Authority=Developer ID Application: .*($team)" && print -r -- "$d" | grep -q 'runtime' || die "${f:t} isn't signed as it should be"
  n=$((n + 1))
done
codesign -d --entitlements - "$app/Contents/Helpers/node" 2>/dev/null | grep -q allow-jit || die "Node lost the right to run"
codesign --verify --deep --strict "$app"; xcrun stapler validate -q "$app"
spctl --assess --type execute -vv "$app" 2>&1 | grep -q 'source=Notarized Developer ID' || die "macOS wouldn't open it"
echo "$n programs signed, accepted by Apple"

# The download: the app, and the Applications folder to drag it into
stage="$work/dmg"; mkdir "$stage"; ditto "$app" "$stage/Yappy.app"; ln -s /Applications "$stage/Applications"
rm -f "$out/Yappy.dmg"
hdiutil create -quiet -volname Yappy -srcfolder "$stage" -fs APFS -format ULMO "$out/Yappy.dmg"
rm -rf "$out/release"; mkdir "$out/release"; ditto "$app" "$out/release/Yappy.app"
echo "$out/Yappy.dmg  $(du -h "$out/Yappy.dmg" | cut -f1)"

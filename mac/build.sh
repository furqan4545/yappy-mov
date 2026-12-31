#!/bin/zsh
# Puts Yappy.app together: the window (Sources), the video program (studio) and its tools (.parts, see parts.sh).
#   mac/build.sh            signed only for this Mac, in mac/.build/Yappy.app
#   mac/release.sh          the real one: signed, checked by Apple, packed as Yappy.dmg
#   OUT=/some/folder mac/build.sh   into another folder, to try something out
set -euo pipefail
here="${0:A:h}"; root="${here:h}"; out="${OUT:-$here/.build}"; app="$out/Yappy.app"; c="$app/Contents"
version="${VERSION:-1.0.0}"; build="${BUILD_NUMBER:-1}"; hf=0.10.7
[[ -x "$here/.parts/bin/ffmpeg" && -x "$here/.parts/bin/node" ]] || "$here/parts.sh"
rm -rf "$app"; mkdir -p "$c/MacOS" "$c/Helpers" "$c/Resources/tools" "$c/Resources/studio"

# The window
# Xcode's own compiler: the command line tools lack the part that SwiftUI needs.
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
xcrun swiftc -O -swift-version 5 -target arm64-apple-macos13.0 -o "$c/MacOS/Yappy" "$here"/Sources/*.swift -framework AppKit -framework SwiftUI -framework ServiceManagement

# The video program and what it needs to run, nothing else
rsync -a --exclude cloud "$root/studio/src" "$c/Resources/studio/"
rsync -a "$root/studio/kit" "$c/Resources/studio/"
# The ear: only our own program and the checksums. What it needs is downloaded while the app is set up (studio/src/ear.ts): nothing heavy goes in here.
rsync -a --exclude __pycache__ --exclude calibrate.py --exclude mac-only.py --exclude pack-library.mjs --exclude "*.md" "$root/studio/ear" "$c/Resources/studio/"
"$here/.parts/bin/node" "$root/studio/ear/pack-library.mjs" "$c/Resources/studio/kit/music/library.json"
cp "$root/studio/package.json" "$root/studio/package-lock.json" "$c/Resources/studio/"
mkdir -p "$c/Resources/studio/node_modules"
for m in gsap jose qrcode-generator three; do rsync -a --exclude examples --exclude "src" --exclude "*.map" --exclude "*.d.ts" "$root/studio/node_modules/$m" "$c/Resources/studio/node_modules/"; done

# Does it start with only what is in here? Something that is missing is found now, and not on somebody's Mac.
"$here/.parts/bin/node" --disable-warning=ExperimentalWarning --input-type=module -e "
  for (const f of ['page.ts', 'server.ts', 'runner.ts', 'pipeline/index.ts', 'pipeline/kit-mcp.ts', 'pipeline/brain-test-mcp.ts', 'pipeline/footage-mcp.ts']) {
    const text = (await import('node:fs')).readFileSync(process.argv[1] + '/src/' + f, 'utf8')
    if (!/process\\.argv\\[2\\]/.test(text)) await import(process.argv[1] + '/src/' + f)
  }
  process.exit(0)" "$c/Resources/studio" || { echo "the video program doesn't start with what is in the app"; exit 1; }

# Its tools
for b in node ffmpeg ffprobe whisper-cli; do cp "$here/.parts/bin/$b" "$c/Helpers/"; done
# Points at nudity in photos and in finished films. Its model lies in studio/kit/guard.
xcrun swiftc -O -swift-version 5 -target arm64-apple-macos13.0 -o "$c/Helpers/see-nudity" "$here/tools/see-nudity.swift" -framework CoreML -framework Vision -framework ImageIO
# Takes the room out of a recording, for "Keep my original voice"
xcrun swiftc -O -swift-version 5 -target arm64-apple-macos13.0 -o "$c/Helpers/clean-voice" "$here/tools/clean-voice.swift" -framework AVFoundation -framework AudioToolbox
from="$here/.parts/hyperframes/node_modules/hyperframes"
if [[ ! -d "$from" ]]; then
  # The very version the videos are made with: the one installed here, or from npm.
  mkdir -p "$here/.parts/hyperframes/node_modules"
  have="$(npm root -g 2>/dev/null)/hyperframes"
  if [[ -f "$have/package.json" && "$(node -p "require('$have/package.json').version")" == "$hf" ]]; then rsync -a "$have" "$here/.parts/hyperframes/node_modules/"
  else (cd "$here/.parts/hyperframes" && npm install --no-audit --no-fund --silent --prefix . "hyperframes@$hf"); fi
fi
rsync -a --exclude "*.map" --exclude "*.d.ts" --exclude "*.d.mts" --exclude "*.d.cts" "$here/.parts/hyperframes/node_modules" "$c/Resources/tools/"
cat > "$c/Resources/tools/hyperframes" <<'W'
#!/bin/sh
# The renderer, run by the Node that is inside the app.
here="$(cd "$(dirname "$0")" && pwd)"
exec "$here/../../Helpers/node" "$here/node_modules/hyperframes/bin/hyperframes.mjs" "$@"
W
chmod +x "$c/Resources/tools/hyperframes"

# Programs may only lie where macOS expects them. Whatever npm put elsewhere moves to Helpers, with a link in its place.
find "$c/Resources" -type f \( -perm -u+x -o -name "*.node" -o -name "*.dylib" \) | while read -r f; do
  file -b "$f" | grep -q Mach-O || continue
  name="${f:t}"
  if [[ -e "$c/Helpers/$name" ]]; then cmp -s "$f" "$c/Helpers/$name" || { echo "two different files called $name"; exit 1; }; else mv "$f" "$c/Helpers/$name"; fi
  rm -f "$f"
  ln -s "$(python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1], os.path.dirname(sys.argv[2])))' "$c/Helpers/$name" "$f")" "$f"
done
for n in "$c"/Helpers/*.node(N); do install_name_tool -add_rpath @loader_path "$n" 2>/dev/null || true; done

# Looks
cp "$root/brand/toys/yappy.png" "$c/Resources/yappy.png"
cp "$root/app/assets/brand/notification.png" "$c/Resources/menubar.png"
"$here/icon.sh" "$c/Resources/AppIcon.icns"
mkdir -p "$c/Resources/Licenses"; cp "$here"/.parts/LICENSE-*.txt "$c/Resources/Licenses/"; cp "$here/LICENSES.md" "$c/Resources/Licenses/README.md"

cat > "$c/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.yapperboard.mac</string>
  <key>CFBundleName</key><string>Yappy.mov</string>
  <key>CFBundleDisplayName</key><string>Yappy</string>
  <key>CFBundleExecutable</key><string>Yappy</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$build</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSArchitecturePriority</key><array><string>arm64</string></array>
  <key>LSApplicationCategoryType</key><string>public.app-category.video</string>
  <key>LSMultipleInstancesProhibited</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSLocalNetworkUsageDescription</key><string>Yappy.mov gets your recordings from your phone and sends the videos back.</string>
  <key>NSDesktopFolderUsageDescription</key><string>Yappy looks here for voice models you already have, so that nothing is downloaded twice, and for your B-roll and music if you chose a folder here.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>Yappy looks here for voice models you already have, so that nothing is downloaded twice, and for your B-roll and music if you chose a folder here.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>Yappy looks here for voice models you already have, so that nothing is downloaded twice, and for your B-roll and music if you chose a folder here.</string>
  <key>NSRemovableVolumesUsageDescription</key><string>Yappy picks pictures, videos and music for your films from the folders you chose.</string>
  <key>NSNetworkVolumesUsageDescription</key><string>Yappy picks pictures, videos and music for your films from the folders you chose.</string>
  <key>NSFileProviderDomainUsageDescription</key><string>Yappy picks pictures, videos and music for your films from the folders you chose.</string>
  <key>NSHumanReadableCopyright</key><string>Videos are made on this Mac, with your own Claude.</string>
</dict></plist>
P
plutil -lint -s "$c/Info.plist"

# Signed from the inside out. Node and the renderer's tools write their own machine code, which needs saying so.
xattr -cr "$app"
sign="${SIGN:--}"
for f in "$c"/Helpers/*(.); do codesign --force --options runtime --timestamp=none --entitlements "$here/helper.entitlements" -s "$sign" "$f" 2>/dev/null; done
codesign --force --options runtime --timestamp=none -s "$sign" "$app"
codesign --verify --deep --strict "$app"
echo "$app  $(du -sh "$app" | cut -f1)"

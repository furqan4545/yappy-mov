#!/bin/zsh
# Builds the programs that go inside Yappy.app: Node, FFmpeg (with x264) and Whisper, so that nobody needs Homebrew.
# They run on macOS 13 and newer, on Macs with Apple chips. Result: mac/.parts/bin. Run once; again only for new versions.
set -euo pipefail
here="${0:A:h}"; parts="$here/.parts"; src="$parts/src"; bin="$parts/bin"
NODE=26.14.0; FFMPEG=9.0.2; WHISPER=1.9.5
export MACOSX_DEPLOYMENT_TARGET=13.0
mkdir -p "$src" "$bin"
get() { [[ -s "$src/$2" ]] || { curl --proto '=https' -fsSL --retry 3 -o "$src/$2.part" "$1" && mv "$src/$2.part" "$src/$2"; }; }

get "https://nodejs.org/dist/v$NODE/node-v$NODE-darwin-arm64.tar.xz" "node-v$NODE-darwin-arm64.tar.xz" &
get "https://nodejs.org/dist/v$NODE/SHASUMS256.txt" "node-sums.txt" &
get "https://ffmpeg.org/releases/ffmpeg-$FFMPEG.tar.xz" "ffmpeg.tar.xz" &
get "https://code.videolan.org/videolan/x264/-/archive/b35605ace3ddf7c1a5d67a2eb553f034aef41d55/x264-b35605ace3ddf7c1a5d67a2eb553f034aef41d55.tar.bz2" "x264.tar.bz2" &
get "https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v$WHISPER.tar.gz" "whisper.tar.gz" &
wait
(cd "$src" && grep " node-v$NODE-darwin-arm64.tar.xz\$" node-sums.txt | shasum -a 256 -c -) || { echo "Node is not the file nodejs.org published"; exit 1; }
for a in ffmpeg.tar.xz x264.tar.bz2 whisper.tar.gz; do shasum -a 256 "$src/$a"; done
[[ "${1:-}" == "--get" ]] && exit 0

cores=$(sysctl -n hw.ncpu)
unpack() { rm -rf "$parts/$2"; mkdir -p "$parts/$2"; tar -xf "$src/$1" -C "$parts/$2" --strip-components 1; }

node_part() { [[ -x "$bin/node" ]] && return; unpack "node-v$NODE-darwin-arm64.tar.xz" node; strip -S -x -o "$bin/node" "$parts/node/bin/node" 2>/dev/null; codesign -f -s - "$bin/node" 2>/dev/null; cp "$parts/node/LICENSE" "$bin/../LICENSE-node.txt"; }
whisper_part() {
  [[ -x "$bin/whisper-cli" ]] && return
  unpack whisper.tar.gz whisper
  cmake -S "$parts/whisper" -B "$parts/whisper/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DCMAKE_OSX_DEPLOYMENT_TARGET=13.0 -DCMAKE_OSX_ARCHITECTURES=arm64 \
    -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_NATIVE=OFF -DGGML_CPU_ARM_ARCH=armv8.4-a+dotprod+fp16 -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DWHISPER_SDL2=OFF >/dev/null
  cmake --build "$parts/whisper/build" --target whisper-cli -j $((cores / 2)) >/dev/null
  cp "$parts/whisper/build/bin/whisper-cli" "$bin/"; cp "$parts/whisper/LICENSE" "$parts/LICENSE-whisper.txt"
}
ffmpeg_part() {
  [[ -x "$bin/ffmpeg" && -x "$bin/ffprobe" ]] && return
  unpack x264.tar.bz2 x264; unpack ffmpeg.tar.xz ffmpeg
  (cd "$parts/x264" && ./configure --prefix="$parts/x264/out" --enable-static --disable-cli --disable-opencl --enable-pic --extra-cflags="-mmacosx-version-min=13.0" >/dev/null && make -j $((cores / 2)) >/dev/null 2>&1 && make install >/dev/null)
  (cd "$parts/ffmpeg" && PKG_CONFIG_LIBDIR="$parts/x264/out/lib/pkgconfig" ./configure --prefix="$parts/ffmpeg/out" --cc=clang --arch=arm64 --disable-autodetect --disable-doc --disable-ffplay --disable-debug --disable-shared --enable-static \
      --enable-gpl --enable-libx264 --enable-zlib --enable-bzlib --disable-iconv --enable-videotoolbox --enable-audiotoolbox --enable-securetransport \
      --extra-cflags="-mmacosx-version-min=13.0" --extra-ldflags="-mmacosx-version-min=13.0" >/dev/null && make -j $((cores / 2)) >/dev/null 2>&1)
  cp "$parts/ffmpeg/ffmpeg" "$parts/ffmpeg/ffprobe" "$bin/"; strip -x "$bin/ffmpeg" "$bin/ffprobe"
  cp "$parts/ffmpeg/COPYING.GPLv2" "$parts/LICENSE-ffmpeg-x264.txt"
}
node_part & n=$!; whisper_part & w=$!; ffmpeg_part & f=$!
for p in $n $w $f; do wait $p || { echo "a part didn't build"; exit 1; }; done
# Real clips are read straight from the internet. Without this the app could never load one.
"$bin/ffmpeg" -hide_banner -protocols 2>/dev/null | grep -qw https || { echo "ffmpeg can't open https"; exit 1; }
for b in node ffmpeg ffprobe whisper-cli; do
  low=$(otool -l "$bin/$b" | awk '/minos/{print $2; exit}'); own=$(otool -L "$bin/$b" | tail -n +2 | grep -cvE '^\s+(/usr/lib|/System)' || true)
  echo "$b: macOS $low and newer, $own outside libraries, $(du -h "$bin/$b" | cut -f1)"
  [[ "$own" == 0 && "${low%%.*}" -le 13 ]] || { echo "$b would not run on other Macs"; exit 1; }
done

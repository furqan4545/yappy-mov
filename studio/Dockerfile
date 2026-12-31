# syntax=docker/dockerfile:1
# The paid studio on Linux. The same image has two uses:
#
# - At Cloudflare (docs/paid-studio.md) it makes one video and is gone: cloudflare/src/box.ts starts src/cloud/job.ts in it.
#   Wrangler builds it for linux/amd64 with cloudflare/wrangler.jsonc.
# - As the whole studio on one machine (docs/cloud.md):
#     docker build -t yapperboard-cloud studio
#     docker run --env-file cloud.env -v yapperboard:/data -p 8080:8080 --shm-size=2g yapperboard-cloud
#
# NOT TESTED: this Mac has no Docker. The whisper.cpp build line and the closed network were tried on the Mac, and
# the browser and ffmpeg lines follow HyperFrames' own Dockerfile (Apache-2.0). Build it and make one video before
# trusting it; docs/cloud.md has the list.

# Whisper, from a fixed release: the one the studio was made with.
FROM debian:bookworm-slim AS whisper
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl cmake g++ make
ARG WHISPER_VERSION=1.9.5
ARG WHISPER_SHA256=ff1a9053feb509ff9d7729703355541ae9690073a6b1c40eb692c962e0dc1720
RUN curl -fsSL -o /tmp/whisper.tar.gz "https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v${WHISPER_VERSION}.tar.gz" \
    && echo "$WHISPER_SHA256  /tmp/whisper.tar.gz" | sha256sum -c - \
    && mkdir /whisper && tar -xzf /tmp/whisper.tar.gz -C /whisper --strip-components=1
# GGML_NATIVE=OFF: the machine that builds this is not the machine that runs it.
RUN cmake -S /whisper -B /whisper/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
    && cmake --build /whisper/build --target whisper-cli -j "$(nproc)"

FROM node:26.15.1-bookworm-slim
ARG TARGETARCH=amd64

# What Chrome needs to start, and fonts for (nearly) every script a caption can be in.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl unzip xz-utils tini libgomp1 \
      libgbm1 libnss3 libatk-bridge2.0-0 libdrm2 libxcomposite1 libxdamage1 libxrandr2 libcups2 libasound2 \
      libpangocairo-1.0-0 libxshmfence1 libgtk-3-0 \
      fontconfig fonts-noto-core fonts-noto-extra fonts-noto-ui-core fonts-noto-cjk fonts-noto-color-emoji fonts-liberation fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* && fc-cache -f

# The same ffmpeg everywhere, instead of whatever Debian has.
ARG FFMPEG_RELEASE=https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-02-28-12-59
ARG FFMPEG_BUILD=ffmpeg-n8.0.1-66-g27b8d1a017
RUN case "$TARGETARCH" in \
      amd64) arch=linux64; sum=26d2ecd0cefba99f9d1ea92252a3a4f743a58df4c1c3cf9f8bbaaa40b1fca5b0 ;; \
      arm64) arch=linuxarm64; sum=d72cc324cb65dd92a9ffe699cc95ccbacfef4def8d3ad9fe2b5164a6a71b9595 ;; \
      *) echo "no ffmpeg for $TARGETARCH" >&2; exit 1 ;; \
    esac \
    && curl -fsSL -o /tmp/ffmpeg.tar.xz "$FFMPEG_RELEASE/$FFMPEG_BUILD-$arch-gpl-8.0.tar.xz" \
    && echo "$sum  /tmp/ffmpeg.tar.xz" | sha256sum -c - \
    && tar -xJf /tmp/ffmpeg.tar.xz -C /usr/local/bin --strip-components=2 --wildcards '*/bin/ffmpeg' '*/bin/ffprobe' \
    && rm /tmp/ffmpeg.tar.xz

COPY --from=whisper /whisper/build/bin/whisper-cli /usr/local/bin/whisper-cli

# HyperFrames 0.10.7 with exactly the Chrome it was released for. Google has none for arm64, Playwright does.
# Chrome's own sandbox needs rights that a container doesn't give, and without them it doesn't start at all. The container is the sandbox:
# it holds one video and no secret. And Cloudflare doesn't let us make /dev/shm bigger, so Chrome uses /tmp.
RUN npm install -g hyperframes@0.10.7 && npm cache clean --force
RUN if [ "$TARGETARCH" = amd64 ]; then \
      npx --yes @puppeteer/browsers@3.3.3 install chrome-headless-shell@158.0.8127.88 --path /opt/chrome; \
    else \
      PLAYWRIGHT_BROWSERS_PATH=/opt/chrome npx --yes playwright-core@1.61.1 install chromium-headless-shell; \
    fi \
    && shell="$(find /opt/chrome \( -name chrome-headless-shell -o -name headless_shell \) -type f | head -1)" \
    && test -n "$shell" && chmod -R a+rX /opt/chrome \
    && printf '#!/bin/sh\nexec "%s" --no-sandbox --disable-dev-shm-usage "$@"\n' "$shell" > /usr/local/bin/chrome-headless-shell && chmod 755 /usr/local/bin/chrome-headless-shell

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY kit ./kit

# The pages that get rendered are written by an AI out of what a stranger said. They may load nothing: every address
# counts as private, and HyperFrames lets a page reach only public ones. (Tried: the picture and the fetch in a test
# scene were refused in snapshot, check and render, and a normal video came out the same.)
ENV NODE_ENV=production \
    PORT=8080 \
    YAPPERBOARD_HOME=/data \
    PRODUCER_HEADLESS_SHELL_PATH=/usr/local/bin/chrome-headless-shell \
    HYPERFRAMES_BROWSER_PATH=/usr/local/bin/chrome-headless-shell \
    PRODUCER_RESTRICT_PAGE_NETWORK=true \
    PRODUCER_NON_PUBLIC_CIDRS=0.0.0.0/0,::/0 \
    HYPERFRAMES_NO_UPDATE_CHECK=1 \
    HYPERFRAMES_SKIP_SKILLS=1 \
    DO_NOT_TRACK=1

# The sound tools of ear/ (Python and their models) would go here. In the paid studio src/ear.ts asks for none of them today, and a film
# gets the music and sounds of kit/. Nothing is missing without them.

# The speech model (574 MB) is part of the image: a container at Cloudflare begins with an empty disk, and has to start in seconds.
# On one machine a new, empty Docker volume gets a copy of it, and accounts, credits and videos live next to it.
RUN mkdir -p /data/models && chown -R node:node /data
USER node
ARG SPEECH_SHA256=394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2
RUN curl -fsSL --retry 3 -o /data/models/ggml-large-v3-turbo-q5_0.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin \
    && echo "$SPEECH_SHA256  /data/models/ggml-large-v3-turbo-q5_0.bin" | sha256sum -c -

# Stops the build when one of the programs can't even start.
RUN whisper-cli --version && ffmpeg -hide_banner -version | head -1 && hyperframes --version && chrome-headless-shell --version

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# tini cleans up after Chrome and passes the stop signal on.
ENTRYPOINT ["tini", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/cli.ts", "cloud"]

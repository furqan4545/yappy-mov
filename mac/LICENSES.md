# What is inside Yappy.mov for Mac

These programs are inside the app as separate files (Contents/Helpers, Contents/Resources/tools). Yappy.mov starts them; they are not part of its own code.

| Program | Licence | Source |
|---|---|---|
| FFmpeg 9.0.2, built with x264 | GPL 2 or later | https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz, https://code.videolan.org/videolan/x264 (commit b35605ac), built by `mac/parts.sh` without changes |
| Node.js 26.14.0 | MIT and others, see LICENSE-node.txt | https://nodejs.org |
| whisper.cpp 1.9.5 | MIT | https://github.com/ggml-org/whisper.cpp |
| HyperFrames 0.10.7 | Apache 2.0 | https://github.com/heygen-com/hyperframes |
| sharp and libvips | Apache 2.0, LGPL 3 | https://github.com/lovell/sharp, https://github.com/libvips/libvips |
| 3D icons: Microsoft Fluent emoji | MIT | https://github.com/microsoft/fluentui-emoji, licence in Contents/Resources/studio/kit/stage/icons |
| Instrument Sans, Instrument Serif | SIL Open Font License 1.1 | licences in Contents/Resources/studio/kit/stage/fonts |
| Montserrat, Caveat, Grandstander | SIL Open Font License 1.1 | licences in Contents/Resources/studio/kit/fonts |
| Nudity check: Marqo/nsfw-image-detection-384, in Apple's Core ML format | Apache 2.0 | https://huggingface.co/Marqo/nsfw-image-detection-384, see Contents/Resources/studio/kit/guard/README.md |
| three.js, GSAP, jose, qrcode-generator | MIT; GSAP its own free licence | in Contents/Resources/studio/node_modules |

You may get the source of the GPL and LGPL parts at the addresses above.

## Downloaded once, while the app is set up

These are not inside the app. It downloads them into `~/.yapperboard` when somebody presses Download, each from the place that publishes it, exactly the versions that are named in
`Contents/Resources/studio/src/ear.ts`, `Contents/Resources/studio/ear` and `Contents/Resources/studio/kit/music/library.json`, and checks every file against its checksum.

| What | Licence | From |
|---|---|---|
| uv 0.13.7, sets up the Python below | MIT or Apache 2.0 | https://github.com/astral-sh/uv |
| earshot 1.0.0 by Leon Lin: makes the sounds and listens to them. Learned from recordings in the public domain, which are named in its CREDITS.md files | MIT, its licence comes with it | https://github.com/Leonxlnx/earshot (commit 7a7f7c5) |
| Python 3.12 | Python Software Foundation License 2 | https://github.com/astral-sh/python-build-standalone |
| NumPy, SciPy, scikit-learn, PyTorch, soundfile (with libsndfile, LGPL 2.1) | BSD 3-Clause and similar | https://pypi.org |
| Numba, llvmlite | BSD 2-Clause | https://pypi.org |
| soxr | LGPL 2.1 | https://pypi.org |
| librosa | ISC | https://pypi.org |
| Transformers, safetensors, Hugging Face Hub | Apache 2.0 | https://pypi.org |
| The listening model CLAP, laion/larger_clap_general | Apache 2.0 | https://huggingface.co/laion/larger_clap_general |
| Music: about 60 pieces to begin with, others when a video needs them | CC0 1.0, the proof for each is in library.json | https://archive.org |

## Downloaded only when somebody chooses a voice model

Nobody needs one. In the settings a person can choose a model that speaks with a copy of their own voice, on this Mac only. Then that model and the program that runs it are downloaded into
`~/.yapperboard/voice-models`, exactly the versions that are named in `Contents/Resources/studio/src/voice-models.ts`, and every file is checked against its checksum.

| What | Licence | From |
|---|---|---|
| audio.cpp 0.9.9, runs all of the models below | Apache 2.0, its licence comes with it | https://github.com/0xShug0/audio.cpp |
| Drama 3 by Fish Audio, made smaller by Jmica. Built with Fish Audio | Fish Audio Community License 1.0: free while a company earns less than 500,000 dollars a year | https://huggingface.co/Jmica/Drama-3-GGUF, of https://huggingface.co/fishaudio/drama-3 |
| VoxCPM2 by OpenBMB | Apache 2.0 | https://huggingface.co/audio-cpp/audio.cpp-gguf, of https://huggingface.co/openbmb/VoxCPM2 |
| Qwen3-TTS 1.7B Base by Alibaba | Apache 2.0 | https://huggingface.co/audio-cpp/audio.cpp-gguf, of https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base |
| ZONOS3-Mini by Zyphra | Apache 2.0 | https://huggingface.co/Zyphra/ZONOS3-Mini |

# Who made what

The code is free to use under the [MIT licence](LICENSE). These things are not part of that.

## Ours, all rights reserved

- **Yappy**, the blue fluffy toy, in every picture of it: `app/assets/brand/`, `app/assets/face/`, `brand/`, `docs/pictures/`
- **The name** Yappy.mov
- **Our videos**: `app/assets/styles/`, `docs/pictures/`

You may use them to build Yappy for yourself. If you give your own version to other people, please give it its own name and its own face.

## Made by other people, under their own licences

| What | Where | Licence |
|---|---|---|
| 3D icons: Fluent Emoji by Microsoft | `studio/kit/stage/icons` | MIT, see the LICENSE there |
| Fonts: Montserrat, Caveat, Grandstander, Instrument Sans, Instrument Serif | `studio/kit/fonts`, `studio/kit/stage/fonts` | SIL Open Font License 1.1, see the files there |
| Music | `studio/kit/music`, listed in `manifest.json` and `library.json` | CC0 |
| Sounds | `studio/kit/sfx`, `studio/kit/stage/sounds`, listed in `manifest.json` and `sounds.json` | Public domain, CC0, or made in code |
| Surfaces for 3D, by Poly Haven | `studio/kit/surfaces`, listed in `manifest.json` | CC0 |
| Pictures in the first film | `studio/kit/first/pictures`, listed in `manifest.json` | CC0, or drawn by us |

The check for nudity (`studio/kit/guard/Nudity.mlmodelc`) is [Marqo/nsfw-image-detection-384](https://huggingface.co/Marqo/nsfw-image-detection-384) (Apache 2.0) in Apple's Core ML format.

The programs that Yappy uses, such as [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache 2.0), [three.js](https://threejs.org) (MIT), [GSAP](https://gsap.com) (its own free licence),
[whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT) and FFmpeg (GPL), are not in this repository. They are fetched when you build it. What ends up in the Mac app is listed in
[mac/LICENSES.md](mac/LICENSES.md). The phone app began with [Expo](https://github.com/expo/expo)'s template (MIT, © 650 Industries, Inc.).

Yappy.mov isn't made by Anthropic, OpenAI, DeepSeek or Apple, and isn't connected to them.

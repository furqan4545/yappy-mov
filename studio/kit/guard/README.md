# The picture check

`Nudity.mlmodelc` says how likely it is that a picture shows nudity or something sexual, 0 to 1. `mac/tools/see-nudity.swift` runs it, on the Mac itself. Nothing is sent anywhere.

It is [Marqo/nsfw-image-detection-384](https://huggingface.co/Marqo/nsfw-image-detection-384) (Apache License 2.0), turned into Apple's Core ML format with `coremltools` 9.0 and not changed otherwise:
one 384 x 384 picture in, the first of its two answers out.

Alone it is not sure enough. On 31 December 2026 our 473 harmless clip stills got up to 0.86 and frames of our own films up to 0.94, and ten famous nude paintings and statues 0.10 to 0.93. So it only points
at pictures, and the AI looks at those and decides. Only when no AI can look does its number count by itself. The numbers are in `studio/src/pipeline/guard.ts`, how everything fits together in `docs/safety.md`.

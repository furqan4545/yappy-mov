# The ear

Makes every sound of a film new, finds the music that fits, and listens to the finished film. The agreement with the rest of the studio is `docs/sound.md`, part 1; `src/ear.ts` is all the
rest of the studio knows about it.

| | |
|---|---|
| `earshot.sha256` | every file of earshot 1.0.0 with its checksum. earshot itself (922 sounds made in code, and the listening model) isn't in here: `SOURCE.md` |
| `worker.py` | the process that `ear.ts` starts: reads jobs from stdin, answers on stdout, one line of JSON each |
| `hear.py` | finds what is heard twice, what covers the voice, and how much goes on |
| `music.py` | what music feels like, and which piece fits some words |
| `alike.npz`, `feels.npz` | what was learned: how much two sounds may differ and still be the same, and what each mood sounds like. Made by `calibrate.py` |
| `shorter.i8`, `pack-library.mjs` | make the app's copy of the music library smaller, see below |
| `calibrate.py` | teaches and measures. Isn't in the app |
| `requirements-*.txt`, `mac-only.py` | every Python package with its checksum, for the two levels "makes" and "listens", and what makes these lists short |

## How it finds what is heard twice

It gets the layer of the sounds alone and never a file name. It cuts the layer where something new begins, lays every two of these moments on top of each other, moved a little in time and in pitch
until they fit best, and counts how far they still differ in 64 bands over 0.66 s. What lies under a louder sound is left out instead of being held against it. How much difference is still
"the same" was learned from 210,000 pairs of sounds. With the listening model, that has a say in the pairs that are not clear.

Times are where a sound begins to be heard. A sound that repeats in itself (steps, coins that go on ringing) is reported too: only who placed it knows that it is one sound.

### How well (28 December 2026, `calibrate.py measure`)

Layers of about 70 sounds whose truth is known, each sound as loud as it happens to be (14 dB between the softest and the loudest), up to 3 % higher or lower, left or right. "Found" is a sound
that is in a group with another one of its kind.

| | without a model | with the listening model |
|---|---|---|
| the 18 sounds of `kit/stage/sounds`, over and over, 0.25 to 1.6 s apart (never learned from) | 97 % found: 90, 99, 100 and 100 % at 0.25, 0.5, 0.9 and 1.6 s | 97 % |
| the same over a place (rain, a café, a fire …) whose loudness is 16 to 28 dB under their peaks | 64 % | 66 % |
| the same sound twice, 0.5 s apart | 17 of 18 | 17 of 18 |
| `paper/rip`, takes 0, 1 and 2, among eleven others | 94 % | 94 % |
| three takes of the same design, designs it never learned from | 86 % | 88 % |
| designs it never learned from, any of four takes, up to 6 s long, 1.6 / 0.9 / 0.5 / 0.25 s apart, so that they lie on top of each other | 87 / 81 / 56 / 23 % | 88 / 82 / 56 / 25 % |
| forty clearly different designs: pairs that were called the same, of 780 | 1.1 | 1.1 |
| a place alone, 40 s: groups that were reported and shouldn't be | 0 to 5, for the fire 9 | 0 to 5, for the fire 10 |

What it takes for the same: the four keys of the kit, `drop` and the tile (both a soft pop), a door that falls shut and the crack of a whip, `boom/deep` and `whoosh/heavy`. A film from before
(428 sounds in 58 s, out of 18 files) is heard as 17 groups: 41 times the tick, 38 and 20 times the tile, 33 times the thud, 28 times the swish. Of its 17 bells only 9: seven sounds a second cover each other.

Where it is weak: many long sounds on top of each other, and short ones in a noisy place. So the mixer leaves the places out of the layer that is listened to (`mixFilm`).

A film of 60 s takes 0.5 to 2 s without the model (the one with 428 sounds too) and 4 s with it (8 s when the model has to be loaded first), on an M5 Pro with three threads. The same film
after a change takes less than 1 s, because what was heard before is remembered.

**Moods** (`calibrate.py feels`): on the 18 pieces of the kit, whose moods somebody wrote down ("epic" counts as excited), the right mood is first 11 times and among the first two 16 times, also when the
piece itself is left out of the measuring stick. The two misses are neighbours (calm heard as romantic, romantic as calm). Under a voice, 15 dB softer and stepping back, no number changes by more
than 0.06. The tagger of earshot (AST) was tried too and made it worse: 10 of 18 among the first two by itself, 13 to 15 together. So it isn't downloaded.

**The library in the app.** What the listening model hears in ten seconds of music are 512 numbers, 3.4 MB for all the pieces. `mac/build.sh` turns them into 96 with the matrix `shorter.i8`, and the library of
the app has 1.1 MB instead of 3.8. Tried with 16 descriptions: the first piece is the same 15 times (the other time it is the second), and 99 % of the best 17 are the same. `music.py` reads both. When library.json
changes, `calibrate.py shorter` makes the matrix anew.

## Setting it up

`ensureEar()` in `src/ear.ts` does it by itself in `~/.yapperboard/ear`, in this order: earshot, uv, Python 3.12.16, the packages of "makes", one round through everything so that machine code is made (about half
a minute); the music to begin with (into `~/.yapperboard/cache/music`); the listening model CLAP and the packages of "listens". Nothing of it is in the app. On a computer that has these things already (uv 0.13.7,
an installed earshot of the same commit, uv's cache) they are cloned from there, after the same check.

From nothing on 28 December 2026, really downloaded, on an M5 Pro: "sounds" 33 s (148 MB), "music" 154 s (183 MB, archive.org is slow), "listens" 96 s (970 MB). With the line cut in the middle of each part, and the app
ended twice, it went on where it was. With everything to clone from: 22 s and 19 s, and nothing is downloaded but the music.
It ends up with 2.0 GB in `ear` and 0.2 GB of music. The listening part needs macOS 14, because PyTorch does; on macOS 13 there is only "makes".

The lists of packages are made like this, with `uv` 0.13.7. `have.txt` holds the versions that earshot was tried with (`uv pip freeze` of its environment); `makes.in` is numpy, scipy, soundfile, soxr
and numba, `listens.in` is that and torch, transformers, librosa and safetensors, all with `==`:

```bash
uv pip compile --no-annotate --no-header --generate-hashes --python-version 3.12 --python-platform aarch64-apple-darwin -c have.txt makes.in
MACOSX_DEPLOYMENT_TARGET=14.0 uv pip compile --no-annotate --no-header --generate-hashes --python-version 3.12 --python-platform aarch64-apple-darwin -c have.txt listens.in
python3 mac-only.py requirements-makes.txt requirements-listens.txt     # leaves the checksums of the files for Macs with Apple chips, 8 KB instead of 128
```

## Trying it by hand

```bash
export YAPPERBOARD_HOME=/tmp/yap    # never the real one
node -e 'import("./src/ear.ts").then(async e => console.log(await e.ensureEar()))'
printf '{"n":1,"do":"hear","files":{"fx":"fx.wav","voice":"voice.wav","music":null,"mix":"mix.wav"}}\n' | (cat; sleep 60) |
  PYTHONPATH=$YAPPERBOARD_HOME/ear/earshot-7a7f7c5 EARSHOT_HOME=$YAPPERBOARD_HOME/ear/models $YAPPERBOARD_HOME/ear/*/venv/bin/python ear/worker.py
```

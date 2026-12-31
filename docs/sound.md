# The sound of a video

How every video gets its music and its sounds. This is the agreement between the parts; whoever changes one of them keeps to it.

## Why it was built anew (28 December 2026)
The same few sounds came back again and again, above all one bell. A film needs many more sounds and much more music, chosen by feeling: is it sad, full
of energy, a demo, a launch? So the whole of earshot is used now.

Measured on one film: 277 sounds in 39 seconds, out of 14 files. `shimmer`, the bell, 20 times. The ticks 98 times. earshot's own critique called it
"launch-grade", 0.95 of 1: it does not notice repetition. So looking for repeats is our own work, and it is done on the finished sound, by listening.

The causes: `kit/styles/real.md` told the director "5 sounds a second" and "every movement that is seen is heard", every movement was mapped to one of 18
files, music came from 2 tracks there and 16 elsewhere, and nobody listened afterwards.

## What stays as it is
- The voice: how the person's own recording is cut and cleaned, and the cloned voice. Approved. The voice is always on top.
- The film plays 1.15 times as fast as it was directed (`SPEED` in finish.ts). Times from the director are divided by it before mixing.
- Final loudness -14 LUFS, peak -1.5 dB. Sounds are soft: they support, they never shout, and words stay easy to understand.
- The same video made twice sounds the same (seeds come from the title and the moment, never from chance).
- Everything runs on the person's own Mac. Nothing they said or made is sent anywhere for this, except the words to their own Claude, as before.

## Nothing heavy inside the app
Everything big is downloaded while the app is set up, or the app itself would be gigabytes. So:
- The app grows by less than 2 MB for all of this. In it are only our own code, the lists (catalogue.json, library.json) and the checksums. `mac/build.sh` makes the app's copy of library.json
  smaller, from 3.8 to 1.1 MB (`studio/ear/pack-library.mjs`); the same music is chosen.
- What was in the app before stays there (18 pieces of music, 115 sounds), so a film always has sound, even before the downloads are finished.
- The rest is downloaded into `~/.yapperboard` while the app is set up, each from the place that publishes it, and everything is checked:

| Part | What | Over the line |
|---|---|---|
| `hear` | the speech model (`pipeline/listen.ts`) | 574 MB |
| `draw` | the small Chrome that draws the pictures (HyperFrames gets it) | 105 MB |
| `sounds` | uv, earshot, Python and the packages of "makes" | 148 MB |
| `music` | the pieces with `first: true` in library.json, whole files from archive.org | 183 MB |
| `listens` | the listening model CLAP and the packages of "listens" | 970 MB |

- The setup window shows these parts with their sizes and asks once (`act('download')` in `src/setup.ts`, remembered in `~/.yapperboard/.setup`). Nothing starts before that. Whoever has the speech model already
  uses the app already and isn't asked. The phone can be connected while it runs.
- What is here already is never downloaded again. Where somebody has uv 0.13.7, earshot, its model or the packages installed, they are cloned.
- An interrupted download goes on where it stopped (`src/download.ts`; of the packages the finished ones stay, Chrome begins again). When something fails the next part goes on, and it is tried again after
  half a minute, or later and later (at last every half hour) as long as nothing comes at all.

## The parts

### 1. The ear: `studio/ear/` (Python) and `studio/src/ear.ts`
The whole earshot 1.0.0 (MIT, Leon Lin, commit 7a7f7c5, from https://github.com/Leonxlnx/earshot), unchanged, with its licence, lies in `~/.yapperboard/ear/earshot-7a7f7c5/`. Only files that are in
`studio/ear/earshot.sha256`, and exactly the same, get there, and they are looked at again at every start. The worker finds it through its Python path.
`studio/ear/worker.py` is one long-lived process that speaks JSON lines over stdin and stdout: `{"n": 7, "do": "make", ...}` is answered by
`{"n": 7, "ok": {...}}` or `{"n": 7, "no": "one plain sentence"}`. It loads the listening model only when something needs it, and it never goes to the internet: `ear.ts` fetches what it needs.

Two levels, because the listening part is big and may be missing (not downloaded yet, or macOS 13):
- **makes**: Python, numpy, scipy, soundfile, soxr, numba. All 922 sounds, measuring, and finding repeats.
- **listens**: also torch, transformers, librosa and the model CLAP `laion/larger_clap_general`. Matching words and feelings to sound. (The AudioSet tagger of earshot is not used and not downloaded.)
Neither may ever stop a video from being made. Without "listens" the stored scores decide. Without "makes" the sounds already in the kit are used, under the same rules.

`ear.ts` is all the rest of the studio knows about it:
```ts
export interface EarState { makes: boolean; listens: boolean; share: number; problem: string | null }
export function ear(): EarState
/** What is downloaded for the sound, for the window. bytes: all of it, share: how much of that is here, done: it has worked once.
 *  Without 'listens' on a Mac that can't have it. */
export interface Part { id: 'sounds' | 'music' | 'listens'; bytes: number; share: number; done: boolean; problem: string | null }
export function earParts(): Part[]
/** Gets all three, one after the other, in the background, and again after an update of the app. Safe to call often. */
export function ensureEar(): Promise<EarState>
export interface MakeAsk { key: string; id: string; seed: number; out: string; dur?: number; pitch?: string; axes?: Partial<Record<'bright' | 'hard' | 'ring' | 'size' | 'space' | 'width' | 'energy' | 'motion', number>> }
export interface Made { key: string; id: string; file: string; seconds: number; peakAt: number; peakDb: number; lufs: number; clean: boolean }
/** 48 kHz stereo WAVs. What can't be made is missing in the answer, with a line in the log. */
export function makeSounds(asks: MakeAsk[], signal?: AbortSignal): Promise<Made[]>
export interface Fits { id: string; score: number; from: number }
/** Music that fits the words best, best first, out of the library. `from`: where in the piece to begin, in seconds of the original. */
export function rankMusic(ask: { words: string; energy: number[]; mood: string; seconds: number; not?: string[] }, signal?: AbortSignal): Promise<Fits[]>
export interface Repeat { times: number[]; alike: number }
export interface Heard {
  /** Groups of moments that sound the same to an ear, whatever the files are called. Found in the layer of the sounds alone. A time is where a sound begins to be heard. */
  repeats: Repeat[]
  /** How many separate sounds are heard, and how many of them are different. */
  sounds: number
  different: number
  /** Moments where the sounds come too near to the voice, in seconds. */
  overVoice: number[]
  /** What the music feels like (without music: everything), 0 to 1 for each mood of types.ts, and how much is going on, second by second. null without "listens". */
  feels: Record<string, number> | null
  energy: number[]
}
export function hearFilm(files: { fx: string; music: string | null; voice: string; mix: string }, signal?: AbortSignal): Promise<Heard>
export function stopEar(): void
```
The process ends by itself after six minutes without work and is started again when needed. A call that fails or takes too long is logged and answered with
"nothing", never with a crash of the video. The packages are installed by `uv` out of a locked list of versions and hashes (`studio/ear/requirements-makes.txt`, `requirements-listens.txt`).

### 2. The catalogue: `studio/kit/ear/catalogue.json`
The 790 sounds of earshot that are good enough for a film, made once by `studio/dev/ear/catalogue.py` by rendering and listening to all 922:
```ts
export interface CatalogueSound {
  id: string            // "paper/rip"
  says: string          // "a sheet of paper torn in one go"
  group: 'thing' | 'move' | 'accent' | 'place' | 'tone' | 'drum' | 'chip'
  seconds: number; loop: boolean
  tonal: boolean        // has a clear pitch: bells, chimes, notes. The ear tires of these first
  learned: boolean      // rebuilt from a real recording
  feel: { energy: number; bright: number; tense: number; warm: number }  // 0 to 1
  moods: Partial<Record<Mood, number>>                                     // 0 to 1
  alike: number         // sounds with the same number sound alike to an ear, whatever they are called
  quality: number       // 0 to 1: clean, and sounds like what it says
}
```
Short enough to be read by Claude as a whole: one line each, `id: says (1.2 s) #7`, with the same number behind all that sound alike.

### 3. The music: `studio/kit/music/library.json`
503 pieces in the public domain (CC0), each with where it comes from and the proof of its licence. Only the 18 old ones lie in the app (`file`). 60 are fetched during setup (`first`), the others when
they are chosen. Both lie in `cacheDir('music')` and are fetched by the same function (`fetchPiece` in `pipeline/music.ts`): only from archive.org, only the very file that was listened to, never twice. When
fetching fails the best one that is here is taken.
```ts
export interface LibraryTrack {
  id: string; title: string; author: string; licence: 'CC0-1.0'; evidence: string; credit: string
  file?: string; first?: true; url: string; sha256: string; bytes: number
  start?: number; cut?: number                            // all times are seconds of the original. A file in the app begins at `start` of it; of what is fetched the good part begins at `cut`
  seconds: number; ends: boolean; bpm: number | null; lufs: number
  vocals: number                                          // 0 to 1. Singing under speech is never used: above 0.25 it isn't in the library
  says: string                                            // "slow warm piano, a few strings, no drums"
  moods: Partial<Record<Mood, number>>; energy: number[]  // energy: 0 to 1, one number for every 5 seconds
  windows: { from: number; e: string }[]                  // what the listening model hears, 512 numbers as int8 in base64 (96 in the app), for ranking by words
}
```
The last pieces used are remembered (`~/.yapperboard/music-used.json`), so that films made one after the other don't share their music.

### 4. The sound designer: `studio/src/pipeline/sound/`
Works the same way for every style: explainers, real clips, cartoon, pencil and 3D.
1. **What is it?** The plan says what kind of video this is (a launch, a demo, an advert, a story, an explanation, an opinion, a feeling), and for every scene how it
   feels and how much energy it has. This comes from the words and from how the voice sounded (`tone.ts`).
2. **The sheet.** Claude reads the words with their times, what is seen, the moments at which something moves, and the whole catalogue, and answers once with a sheet:
   the music in words, with its energy over the film, and a short list of sounds: when, which one, why, how loud. Fewer and right beats many. Silence is a choice too.
3. **The rules, in code** (`rules.ts`), whatever Claude says. They are about the ear, not about taste:
   - The same sound at most twice in a film, never within 8 seconds, the second time as another take, and only two sounds of a film may come back at all. "The same" means the same `alike`, not the same name.
   - Things that make their sound again because they are seen doing it again (steps, typing, a heartbeat) are one sound that goes on, not many.
   - Tonal ones (bells, chimes, notes) at most two in a film, at least 5 seconds apart, and not two of the same kind.
   - On average no more than about one sound a second, no more than three in any one second, and nothing in the 0.7 seconds before an accent.
   - No sound for a movement only because it moves: about one in seven seconds is the most, and two to four accents in a film. One place at a time.
4. **Made** by the ear, with a new take for this film. **Mixed** under the voice; the music steps back while somebody speaks and opens up where the feeling turns.
5. **Listened to**, always (`hearFilm`), on the layer of the sounds alone and on the whole. Places (rain, a café) are left out of that layer: over one, only 64 % of the short sounds that
   come twice are found, and 97 % without. What repeats is replaced or taken out, what covers the voice gets softer, music that feels like something else is changed for the next best. At most
   three rounds; then the repeats that are left are taken out. A film with repeats is never sent.
6. What was used, why, and what was heard is written to `work/sound.json` next to the film.

## The person's own music (since Mac 1.3.14)

A folder on the Mac with their own songs (`studio/src/music-folder.ts`), chosen in the window, in Settings › Files or in the menu. Kept in `~/.yapperboard/music-folder.json`.

- With a folder every video gets a song out of it. Without one, or when it is gone, empty or can't be read, the music comes from our library as before.
- The ear listens to every song once, about a second each (`song` in `ear/worker.py`): moods, energy, singing or not, and the same 96 numbers the library has. Kept in `music-folder-heard.json`, and new files are heard by themselves.
- The sound designer sees the names and what was heard (at most 80 songs, the nearest ones first) and picks three. The first that wasn't in one of the last films is played. It isn't swapped afterwards because the ear finds it feels different.
- Files under 20 seconds are sounds and no music.
- `YAPPERBOARD_MUSIC=<folder> node dev/resound.ts …` tries it on a finished film.


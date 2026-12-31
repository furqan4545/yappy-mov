# The voice cloner on somebody's own Mac

The Mac app checks the computer and offers a list of voice models that people can download, each with what it needs. It recommends one according to the size of the machine, the person chooses, and
nobody needs any of them.

## What it is
Without it every video keeps the person's own recording, cleaned up. That stays the usual way and is good. With it the phone also offers "Use my cloned voice".
Whoever has VoiceStudio or a Fish Audio key already (engines `voicestudio` and `fish` in `pipeline/voice-engines.ts`) keeps using that; nothing changes for them unless they choose a model here.

All models run through one program, **audio.cpp 0.9.9** (Apache 2.0, https://github.com/0xShug0/audio.cpp, macOS 13.3 and newer, `audio-v0.9.9-bin-macos-arm64-metal.tar.gz`, 47 MB). It speaks HTTP on this computer only:
started with a `server.json` (`{"host":"127.0.0.1","port":…,"backend":"metal","device":0,"threads":4,"lazy_load":true,"max_loaded_models":1,"models":[{"id":"voice","family":…,"path":…,"task":"tts" or "clon","mode":"offline"}]}`),
then `POST /v1/audio/speech` with `{"model":"voice","input":text,"response_format":"json","voice_ref":{"type":"path","path":sample.wav},"reference_text":words of the sample,"seed":…}`, answered with the WAV as base64.

## The list
Measured on 28 December 2026 on an M5 Pro with 48 GB, with one person's sample (17.9 s) and audio.cpp 0.9.9 (Drama 3 with 0.9.4). Every word was right in every take.

| Model | Download | Memory while speaking | Time for a second of speech | Likeness (1 = the same) | Needs | Recommended |
|---|---|---|---|---|---|---|
| Drama 3 | 20.3 GB | 20.0 GB | 0.84 s, and 40 s to load | 0.57 to 0.72 | 36 GB | from 48 GB |
| VoxCPM2 | 2.96 GB | 3.7 GB | 0.52 s | 0.81 to 0.84 | 16 GB | 16 to 47 GB |
| Qwen3-TTS | 2.70 GB | 4.8 GB | 0.32 s | 0.78 | 16 GB | never first |
| ZONOS3-Mini | 1.16 GB | 1.9 GB | 0.05 s | 0.78 | 8 GB | below 16 GB |

Likeness is the cosine of ZONOS3's own speaker fingerprint; two halves of that sample give 0.92, a stranger 0.18. It says how close the voice is, not how alive it sounds: people who vote by ear put Drama 3 first.
No Mac with 8, 16 or 36 GB was here to try it on.

How each one wants to be asked:
- `voxcpm2`: `"options":{"ultimate_clone":true}` with the sample and its exact words (without it the likeness is much lower), and in server.json `"session_options":{"voxcpm2.audiovae_encoder_sample_capacity":512000}`, or a sample over 15 s fails.
- `zonos3`: three files, `backbone-ptq.gguf`, `zac-keep2.gguf`, `spk-encoder.gguf`, in one folder; `path` is the backbone FILE, not the folder. It takes NO `reference_text`: with it the request is refused with 400.
- `qwen3_tts` and `fish_drama3`: sample and its words, nothing special.

The numbers for memory and speed are measured with `studio/dev/voice/measure.py`, not copied from anywhere. See the table in `studio/src/voice-models.ts`; it is the only place where a model is described.
Not on the list, although they sound good: OmniVoice, Reverb, F5, Breeze TTS 2, Higgs 3, Fish S2 (their licences forbid videos that earn money, or use inside an app).

**Drama 3** (Fish Audio Community License): free while a company earns less than 500,000 dollars a year; the line "Built with Fish Audio" has to be shown, which the credits of every video made with it already do. The licence
doesn't allow offering it in an app whose main purpose is voice cloning. Ours makes videos, and the voice is an extra.

## studio/src/voice-models.ts
```ts
export type VoiceModelId = 'drama3' | 'voxcpm2' | 'qwen3' | 'zonos3'
export interface Machine { chip: string; memoryGB: number; freeGB: number; macos: string }
export interface VoiceModel {
  id: VoiceModelId; name: string; maker: string
  about: string            // one short sentence: "Closest to your real voice."
  languages: string        // "30 languages", "English and 9 more"
  bytes: number            // what is downloaded, the program not counted
  needsGB: number          // the least memory a Mac must have
  takesGB: number          // the memory it takes while it speaks, measured
  credit: string | null    // the line its licence wants to see
  can: boolean; why: string | null            // "Needs a Mac with 48 GB of memory. This one has 16 GB." or "Needs 25 GB of free space. There are 12 GB."
  recommended: boolean     // exactly one, or none when nothing fits
  state: 'none' | 'loading' | 'ready' | 'problem'; share: number; problem: string | null
  chosen: boolean          // speaks the videos
  here: boolean            // another program on this Mac has the very same files: "Use", and nothing is downloaded
}
export function machine(): Machine
export function voiceModels(): VoiceModel[]          // at once, best first
export function getVoiceModel(id: VoiceModelId): void     // downloads (goes on where it stopped, checked by sha256), and chooses it when it is there
export function chooseVoiceModel(id: VoiceModelId | null): void   // null: none of them
export function dropVoiceModel(id: VoiceModelId): void    // deletes the files again, stops a download
```
- What doesn't fit the machine is shown, but can't be downloaded, and says why. The check counts, not only the window: `getVoiceModel` refuses it too.
- Files lie in `homeDir()/voice-models/<id>/`, the program in `homeDir()/voice-models/audio.cpp-0.9.9/`. `download.ts` does the fetching. Addresses are fixed to one revision, with sha256.
- Never two at once, never while a video is being made into words by Whisper; the program is ended two minutes after the last sentence, because it holds the memory.
- A new engine `local` in voice-engines.ts: `make` keeps the sample and its words on this computer (nothing is sent anywhere), `say` asks the program, `forget` deletes them. A voice belongs to a person, not to a model:
  when somebody chooses another model, the same sample is used and nobody has to record again.
- Tone words in square brackets (`[warm] …`) are only for models that know them (Drama 3). For the others they are taken out before speaking.
- `speak()` in voice.ts hears every sentence again and repeats it when a word is wrong. That stays the judge for all of them.
- The phone: `GET /v1/voice` says `off` (with the sentence to agree to) as soon as a model is ready. The yes is still asked for before any copy of a voice is made.

## The local page
- `GET /status` gets `voices: { machine: Machine; models: VoiceModel[]; other: 'voicestudio' | 'fish' | null }` (`other`: what speaks today when none of these is chosen).
- `POST /do?what=voice-get&id=…`, `voice-choose&id=…` (`id=none`), `voice-drop&id=…`.

## The window
- Setup, after "Your tools": one page, "Your own voice, spoken by AI", clearly optional: what this Mac is (chip, memory), the recommended model with its size, "Download 3 GB", "Other Models…" (opens the settings) and "Not Now".
- Settings, Sound and Voice: this Mac's chip and memory, and the list: each with what it is good at, download size, memory it needs, languages; the recommended one says so; Download, progress, Use, Remove. What doesn't fit is dimmed and says why.

## Never download what is here already (28 December, 1.3.5)
- **Qwen3-TTS is the usual one** from 16 GB of memory, ZONOS3-Mini below that. Drama 3 and VoxCPM2 are behind "Show All Models". Decided after hearing all four.
- When the window shows the models it asks for `voice-look`: `voice-finder.ts` looks through the whole Mac for files of exactly the right size (about 20 seconds, at low priority). One that is found is
  cloned, which takes no room on the same disk, and checked by its sha256. A download that is pressed meanwhile waits for the search. Downloads, Documents and Desktop are only looked through from the list of all
  models (`id=all`), because macOS asks the person for a permission there. Other apps' containers, iCloud and Photos are left out.
- VoiceStudio speaks with what it has: Drama 3, or VoxCPM2 in its original files, which audio.cpp can't read (`voice-studio&id=…`, `STUDIO_MODELS`). `voices.studio` says what it has and what speaks. VoxCPM2 is
  brought to the person's own pace there too, from the sample VoiceStudio keeps.
- Only these exact files are known. Another size of the same model (a bigger or smaller packing) is not recognised.

## Decided while it was built
- An earlier yes (for VoiceStudio or Fish Audio) also counts for a model from the list: that copy is made on this Mac and never leaves it, which is less than what was agreed to. The other way round it is asked again.
- Every take is brought to the pace of the person's own sample, and never made more than 1.12 times faster (`tempoFor` in voice-finish.ts), so Drama 3 sounds as it always did. VoxCPM2 and Qwen3 hurry in long sentences: 242 and 269 words a minute for somebody who
  talks at 184. VoiceStudio and Fish Audio stay at the fixed 1.12 that was approved.
- A model that doesn't know the language of a note is noticed before the video is planned; the video then keeps the recording and the phone says why.
- Choosing another model never cuts a sentence off. A video that has begun is finished with the model it began with, and its credit is the one of that model.

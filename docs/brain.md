# Who thinks: the model that makes the videos

On their own Mac people choose which model makes their videos, see every detail about it, and can check with one button that it really works.

| id | Name | Model | Runs through | Paid with |
|---|---|---|---|---|
| `opus` | Claude Opus 5.6 (the usual one) | `claude-opus-5-6` | Claude Code | their Claude plan |
| `sonnet` | Claude Sonnet 5.6 | `claude-sonnet-5-6` | Claude Code | their Claude plan |
| `fable` | Claude Fable 5.2 | `claude-fable-5-2` | Claude Code | their Claude plan, Fable may need usage credits on top |
| `astra` | GPT-6.3 Astra | `gpt-6.3-astra` | OpenAI's Codex | their ChatGPT plan: Plus, Pro, Business, Edu, Enterprise. Not Free |
| `deepseek` | DeepSeek V4.1 Flash | `deepseek-flash` | Claude Code, pointed at `https://api.deepseek.com/anthropic` | their own DeepSeek key |

DeepSeek's `deepseek-v4-pro` can't see pictures (its own docs: they are replaced by the words "[Unsupported Image]"), and a director who can't see the film can't make one. So it isn't offered.

## Rules
- **Nothing is swapped silently.** When the chosen model can't be used, the video stops with one plain sentence that says why and what to do, and every finished video remembers which model
  really made it (`madeBy` in video.json, taken from what the program reports, not from what was asked for).
- **Usual settings are the best ones:** Opus, thinking "as hard as it can" (xhigh). Nobody has to open the settings.
- **No secret leaves the Mac.** The DeepSeek key lies in the macOS Keychain, put there by the Mac app. The app hands it to the studio over the local page (`POST /do?what=brain-key`, in the body, never in the
  address), the studio keeps it in memory only, never in a file, a log, an error message or a list of running programs, and gives it only to the one program that talks to DeepSeek.
- What somebody has set up for their own Claude Code or Codex (config, skills, memory, MCP servers) has no influence on the videos, and nothing there is changed.
- The paid cloud studio has nothing to do with this file.

## studio/src/brain.ts
```ts
export type BrainId = 'opus' | 'sonnet' | 'fable' | 'astra' | 'deepseek'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export interface Check { id: 'program' | 'account' | 'answer' | 'shape' | 'tools' | 'sees'; ok: boolean | null; text: string }   // null: not reached. text: one plain sentence with the detail
export interface Tested { at: number; ok: boolean; seconds: number; usd: number | null; model: string | null; checks: Check[]; problem: string | null }
export interface BrainInfo {
  id: BrainId; name: string; maker: 'Anthropic' | 'OpenAI' | 'DeepSeek'; model: string
  about: string                       // "Makes the best videos. Uses the most of your plan."
  efforts: Effort[]                   // what it knows, from low to high
  can: 'yes' | 'no' | 'unknown'       // from what is known without asking the model
  why: string | null                  // "Your ChatGPT plan is Free. Astra needs Plus or higher."
  tested: Tested | null               // the last test, kept on disk; gone when program, account or key changed
  testing: boolean
}
export interface Account { program: string | null; version: string | null; path: string | null; signedIn: boolean; plan: string | null; detail: string | null }
export interface BrainState { chosen: BrainId; effort: Effort | 'auto'; auto: Effort; brains: BrainInfo[]; accounts: { claude: Account; codex: Account; deepseek: Account } }
export function brainState(): BrainState                       // at once, from what is known; looked at again in the background
export function chooseBrain(id: BrainId, effort?: Effort | 'auto'): void   // kept in homeDir()/brain.json
export function setKey(key: string | null): void
export function testBrain(id: BrainId): Promise<Tested>
```
**The test** is the real thing in small, with the very code that makes the videos (askClaude with the same options), about 10 to 30 seconds: the program is there and new enough, the account is signed in and its
plan has this model, it answers, it fills in a form (a schema with nesting and a list), it uses our own tools (a tiny set over the same MCP server), and it can see (a tool gives it a picture with a number that is
drawn at random, and it has to say the number). It also says how long it took and which model answered. When one fails the next ones that need it are not reached.

## The local page
- `GET /status` gets `brain: BrainState`, and `details` (below).
- `POST /do?what=brain-choose&id=opus&effort=auto`, `what=brain-test&id=...` (answers at once, the result comes with /status), `what=brain-key` with the key as the body (empty body forgets it),
  `what=codex-install`, `what=codex-login`, `what=claude-login`, `what=claude-logout`? No: signing out is theirs to do in Claude.
- `details`: everything the settings window shows about the rest:
```ts
{ version: string; home: string; log: string
  tools: { id: string; name: string; version: string | null; bytes: number | null; state: 'ready' | 'loading' | 'missing' | 'problem'; share: number; where: string | null; about: string }[]
  sound: { makes: boolean; listens: boolean; sounds: number; music: { here: number; all: number } }
  voice: { state: string; engine: string | null; name: string | null }
  space: { videos: number; tools: number; music: number }   // bytes on the disk
  tunnel: { state: 'open' | 'opening' | 'off'; address: string | null }
  videos: { made: number; folder: string } }
```

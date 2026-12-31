// The models we may use, what they cost, and how they are asked. One list for the studio, which divides the money of a video,
// and for the Worker (cloudflare/src/ai.ts), which guards it. A model that isn't in here can't be used: nobody could limit its spending.

export interface Price {
  /** Dollars per million tokens. */
  in: number
  out: number
  /** Reading from the cache. Writing costs 1.25 times "in" (kept 5 minutes) or twice "in" (kept an hour). */
  read: number
  /** Some models cost more once a prompt is longer than this. */
  long?: { over: number; in: number; out: number; read: number }
  /** Asked with OpenAI's kind of messages instead of Anthropic's: see chat.ts. */
  chat?: true
}

/**
 * Names without a slash are Claude, asked directly with an Anthropic key: platform.claude.com/docs/en/about-claude/pricing on 26 Dec 2026.
 *
 * Names with a slash are asked at OpenRouter, by the Worker. Prices from openrouter.ai/api/v1/models on 28 Dec 2026. All of these have
 * a provider that stores nothing (openrouter.ai/api/v1/endpoints/zdr). claude-opus-5.6 has none, so it isn't here. Where providers ask
 * different prices, this is the most we pay: the Worker sends it along as the limit.
 */
export const PRICES: Record<string, Price> = {
  'claude-opus-5-6': { in: 4, out: 20, read: 0.2 },
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2 },
  'claude-opus-5': { in: 5, out: 25, read: 0.5 },
  'claude-opus-4-8': { in: 5, out: 25, read: 0.5 },
  'claude-sonnet-5-6': { in: 2, out: 10, read: 0.1 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.1 },
  'claude-sonnet-5': { in: 2, out: 10, read: 0.2 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01, long: { over: 100_000, in: 0.5, out: 2.5, read: 0.05 } },

  'anthropic/claude-sonnet-5.6': { in: 2, out: 10, read: 0.1 },
  'anthropic/claude-haiku-5.5': { in: 0.1, out: 0.5, read: 0.01, long: { over: 100_000, in: 0.5, out: 2.5, read: 0.05 } },
  'openai/gpt-6.2-sol': { in: 2, out: 10, read: 0.1, long: { over: 272_000, in: 4, out: 15, read: 0.2 }, chat: true },
  'openai/gpt-6.1-terra': { in: 1, out: 5, read: 0.05, long: { over: 272_000, in: 2, out: 7.5, read: 0.1 }, chat: true },
  'openai/gpt-6-luna': { in: 0.1, out: 0.5, read: 0.01, long: { over: 272_000, in: 0.2, out: 0.75, read: 0.02 }, chat: true },
  'google/gemini-3.8-flash': { in: 0.825, out: 4.125, read: 0.0825, chat: true },
  'z-ai/glm-5.4': { in: 1.4, out: 4.4, read: 0.26, chat: true },
  // Asked in Anthropic's words: tools, and pictures inside their answers, were tried that way on 28 Dec 2026. Its cheapest provider asks
  // 0.02 and 0.10, but about 35 that store nothing are below this. So it still works when the cheapest one is down, and the bill says what it was.
  'deepseek/deepseek-v4.1-flash-1214': { in: 0.15, out: 0.6, read: 0.02 },
}
const SHORT_NAMES: Record<string, string> = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' }
export const DEFAULT_MODEL = 'claude-sonnet-5-6'
/** The most one video may cost, all calls together. */
export const DEFAULT_MAX_USD = 1.25

/** Asked through our Worker, at OpenRouter. */
export const throughWorker = (model: string): boolean => model.includes('/')

/** The exact model, or an error: a model without a known price could spend without limit. */
export function knownModel(asked: string): string {
  const model = SHORT_NAMES[asked] ?? asked
  if (!PRICES[model]) throw new Error(`The price of the model "${asked}" isn't known, so its spending can't be limited. Use one of: ${Object.keys(PRICES).join(', ')}.`)
  return model
}

export interface Usage {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
  cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null
  /** One entry per model that worked on the answer, when a second model had to step in. */
  iterations?: (Usage & { model?: string })[] | null
  /** OpenRouter says itself what the answer cost, in dollars. */
  cost?: number | null
}

const DEAREST = Object.values(PRICES).reduce((a, b) => (b.out > a.out ? b : a))

/** What an answer cost. What the bill says counts; without a bill it is worked out from the tokens. */
export function costOf(model: string, u: Usage): number {
  if (typeof u.cost === 'number' && u.cost >= 0) return u.cost
  if (u.iterations?.length) return u.iterations.reduce((t, i) => t + costOf(i.model ?? model, { ...i, iterations: null }), 0)
  const read = u.cache_read_input_tokens ?? 0
  const written = u.cache_creation_input_tokens ?? 0
  const kept1h = Math.min(written, u.cache_creation?.ephemeral_1h_input_tokens ?? 0)
  const fresh = u.input_tokens ?? 0
  const known = PRICES[model] ?? DEAREST
  const p = known.long && fresh + read + written > known.long.over ? known.long : known
  return (fresh * p.in + read * p.read + (written - kept1h) * p.in * 1.25 + kept1h * p.in * 2 + (u.output_tokens ?? 0) * p.out) / 1e6
}

/** The most a request can cost: `seen` tokens were sent before and come from the cache, `fresh` ones are new. */
export function mostFor(model: string, o: { seen: number; fresh: number; maxTokens: number }): number {
  const known = PRICES[model] ?? DEAREST
  const p = known.long && o.seen + o.fresh > known.long.over ? known.long : known
  return (o.seen * p.read + o.fresh * p.in * 1.25 + o.maxTokens * p.out) / 1e6
}

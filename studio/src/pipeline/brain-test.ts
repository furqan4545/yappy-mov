// Tries a model with the very code that makes the videos, in small: does it answer, does it fill in a form, does it use our tools, and can
// it see? All of it is one question, because that is how the real work goes too. It takes ten to thirty seconds.
import { randomInt } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BRAINS, type Account, type BrainId, type Check, type Effort, type Tested } from '../brain.ts'
import { misfit } from './form.ts'
import { newNumber, type TestBook } from './brain-test-tools.ts'
import { ClaudeError, askBrain, type ClaudeAnswer } from './claude.ts'

/** A list, things inside things, a number, one that may be empty and one that may be missing: all that the real forms have. */
const form = {
  type: 'object',
  additionalProperties: false,
  required: ['number', 'words', 'look'],
  properties: {
    number: { type: 'string', description: 'The number in the picture, digit by digit' },
    words: {
      type: 'array',
      minItems: 2,
      description: 'The words, in their order',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'word', 'feel'],
        properties: { n: { type: 'integer' }, word: { type: 'string' }, feel: { type: 'object', additionalProperties: false, required: ['energy', 'note'], properties: { energy: { type: 'number', description: '0 to 1' }, note: { type: ['string', 'null'], description: 'Always null' } } } },
      },
    },
    look: { type: 'string', enum: ['light', 'dark'], description: 'Is the ground of the picture light or dark?' },
    title: { type: 'string', description: 'Leave this out' },
  },
}

const WORDS = ['lantern', 'harbour', 'velvet', 'compass', 'orchard', 'thimble', 'glacier', 'saddle', 'pepper', 'anchor', 'meadow', 'copper', 'feather', 'tunnel', 'walnut', 'ribbon', 'candle', 'marble']

export interface TestAsk {
  id: BrainId
  effort: Effort
  /** What is known about the account it runs with. */
  account: Account & { old?: string | null }
  /** Why it can't work, when that is known without asking. */
  why: string | null
  detail: string | null
  /** Another model through the same program, for our own tests. */
  model?: string
}

export async function runTest(o: TestAsk): Promise<Tested> {
  const { name } = BRAINS[o.id]
  const { account: a } = o
  const at = Date.now()
  const checks: Check[] = [
    { id: 'program', ok: null, text: 'The program that runs it' },
    { id: 'account', ok: null, text: 'The account' },
    { id: 'answer', ok: null, text: 'It answers' },
    { id: 'shape', ok: null, text: 'It fills in a form' },
    { id: 'tools', ok: null, text: 'It uses Yappy’s tools' },
    { id: 'sees', ok: null, text: 'It can see pictures' },
  ]
  let answer: ClaudeAnswer | null = null
  const end = (problem: string | null): Tested => ({ at, ok: checks.every(c => c.ok), seconds: Math.round((Date.now() - at) / 100) / 10, usd: o.id === 'deepseek' && answer ? answer.costUsd : null, model: answer?.model ?? null, checks, problem })
  const say = (id: Check['id'], ok: boolean, text: string) => Object.assign(checks.find(c => c.id === id)!, { ok, text })

  const program = o.id === 'astra' ? 'Codex' : 'Claude Code'
  if (!a.program || a.old) {
    say('program', false, a.old ?? `${program} isn’t on this Mac.`)
    return end(o.why ?? a.old ?? `${program} isn’t on this Mac.`)
  }
  say('program', true, `${program}${a.version ? ` ${a.version}` : ''} is on this Mac.`)
  if (o.why) {
    say('account', false, o.why)
    return end(o.why)
  }
  say('account', true, o.id === 'deepseek' ? `Your key is accepted${o.detail ? `, ${o.detail.replace(/^No/, "no")}` : ""}.` : `${o.id === 'astra' ? 'ChatGPT' : 'Claude'} is signed in${a.plan ? `, ${a.plan} plan` : ''}.`)

  const dir = mkdtempSync(join(tmpdir(), 'yap-test-'))
  try {
    const start = randomInt(WORDS.length)
    const book: TestBook = { number: newNumber(), words: [WORDS[start]!, WORDS[(start + 7) % WORDS.length]!], log: join(dir, 'log.txt') }
    writeFileSync(join(dir, 'book.json'), JSON.stringify(book))
    writeFileSync(book.log, '')
    try {
      answer = await askBrain(o.id, o.effort, {
        dir,
        system: 'This is a short test of your tools. Do exactly what is asked, with the tools you have, and answer in the form. Don’t explain anything.',
        prompt: 'Look at the picture with see_picture. Get word 1 and word 2 with get_word. Then fill in the form: the number in the picture and the two words.',
        kit: { command: process.execPath, args: [join(import.meta.dirname, 'brain-test-mcp.ts'), join(dir, 'book.json')], env: {} },
        schema: form,
        model: o.model,
        timeoutMs: 150_000,
      })
    } catch (err) {
      const e = err as Error
      const plain = e instanceof ClaudeError && e.kind !== 'failed'
      if (!plain) console.error(`The test of ${name} failed: ${e.message}`)
      const text = plain ? e.message : /too long/.test(e.message) ? `${name} took too long to answer. Try again in a moment.` : `${name} didn’t answer. Check the internet connection and try again.`
      // Signed out, a plan without this model, no money left: that stays until somebody does something. A limit, a busy service or no internet goes by.
      const stays = e instanceof ClaudeError && (e.kind === 'login' || e.kind === 'model' || /no money left/i.test(e.message))
      say(e instanceof ClaudeError && e.kind === 'login' ? 'account' : 'answer', false, text)
      return { ...end(text), ...(stays ? { stays } : {}) }
    }
    const said = answer.data as { number?: string; words?: { n: number; word: string }[] } | undefined
    say('answer', true, `${name} answered in ${Math.max(1, Math.round(answer.ms / 1000))} seconds.`)
    const wrong = said ? misfit(form, said, 'The form') : 'It came back empty'
    if (wrong) {
      say('shape', false, `It didn’t fill in the form the way it was asked to. ${wrong}.`)
      return end(`${name} answers, but not in the form Yappy needs. Try the test again, or choose another model.`)
    }
    say('shape', true, 'It filled in a form without a mistake.')
    const calls = readFileSync(book.log, 'utf8').split('\n').filter(Boolean)
    if (!book.words.every((w, k) => calls.includes(`get_word ${k + 1}`) && said!.words?.[k]?.word.toLowerCase().includes(w))) {
      say('tools', false, calls.length ? 'It used Yappy’s tools, but gave back something else than they said.' : 'It didn’t use Yappy’s tools.')
      return end(`${name} answers, but can’t work with Yappy’s tools. Try the test again, or choose another model.`)
    }
    say('tools', true, `It used Yappy’s own tools, ${calls.length} times.`)
    const number = String(said!.number ?? '').replace(/\D/g, '')
    if (number !== book.number) {
      say('sees', false, `It was shown the number ${book.number} and read ${number || 'nothing'}.`)
      return end(`${name} answers, but can’t see pictures well enough to check a video. Try the test again, or choose another model.`)
    }
    say('sees', true, `It was shown a picture with a number and read it: ${number}.`)
    return end(null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

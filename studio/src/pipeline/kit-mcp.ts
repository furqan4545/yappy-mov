// A tiny MCP server (stdin/stdout) that hands Claude Code the scene tools and nothing else.
// Claude Code starts it with the video's kit.json; see claude.ts.
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { huntTools } from './real/tune.ts'
import { stageTools } from './stage/desk.ts'
import { sceneTools, type SceneBook } from './tools.ts'

const book = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as SceneBook
const tools = book.only === 'see' ? huntTools(book.root, book.real!, book.language) : book.only === 'stage' ? stageTools(book) : sceneTools(book)
const send = (m: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)

// When Claude is stopped, whatever a tool has started stops too.
const stop = new AbortController()
const end = () => {
  stop.abort()
  setTimeout(() => process.exit(0), 300)
}
process.on('SIGTERM', end)
process.stdin.on('close', end)

createInterface({ input: process.stdin }).on('line', async line => {
  let m: { id?: number | string; method?: string; params?: Record<string, unknown> }
  try {
    m = JSON.parse(line)
  } catch {
    return
  }
  if (m.id === undefined) return
  switch (m.method) {
    case 'initialize':
      return send({ id: m.id, result: { protocolVersion: (m.params?.protocolVersion as string) ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'yapperboard-kit', version: '1.0.0' } } })
    case 'ping':
      return send({ id: m.id, result: {} })
    case 'tools/list':
      return send({ id: m.id, result: { tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.input })) } })
    case 'tools/call': {
      const tool = tools.find(t => t.name === m.params?.name)
      if (!tool) return send({ id: m.id, error: { code: -32602, message: 'No such tool' } })
      try {
        const r = await tool.run((m.params?.arguments as Record<string, unknown>) ?? {}, stop.signal)
        return send({ id: m.id, result: { content: [{ type: 'text', text: r.text }, ...(r.images ?? []).map(x => ({ type: 'image', data: x.base64, mimeType: x.mime }))], isError: !!r.failed } })
      } catch (err) {
        return send({ id: m.id, result: { content: [{ type: 'text', text: (err as Error).message.slice(0, 1500) }], isError: true } })
      }
    }
    default:
      return send({ id: m.id, error: { code: -32601, message: 'Not supported' } })
  }
})

// Hands Claude Code the footage tools and nothing else, over stdin and stdout (MCP). Started by footage-choose.ts.
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { footageTools, type FootageBook } from './footage-tools.ts'

const tools = footageTools(JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as FootageBook)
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
  const answer = (result: object) => send({ id: m.id, result })
  if (m.method === 'initialize') return answer({ protocolVersion: (m.params?.protocolVersion as string) ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'yapperboard-footage', version: '1.0.0' } })
  if (m.method === 'ping') return answer({})
  if (m.method === 'tools/list') return answer({ tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.input })) })
  if (m.method !== 'tools/call') return send({ id: m.id, error: { code: -32601, message: 'Not supported' } })
  const tool = tools.find(t => t.name === m.params?.name)
  if (!tool) return send({ id: m.id, error: { code: -32602, message: 'No such tool' } })
  try {
    const r = await tool.run((m.params?.arguments as Record<string, unknown>) ?? {}, stop.signal)
    answer({ content: [{ type: 'text', text: r.text }, ...(r.images ?? []).map(x => ({ type: 'image', data: x.base64, mimeType: x.mime }))], isError: !!r.failed })
  } catch (err) {
    answer({ content: [{ type: 'text', text: (err as Error).message.slice(0, 800) }], isError: true })
  }
})

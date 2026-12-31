// The two tools of the test in brain-test.ts, handed over the same way as the real ones (kit-mcp.ts): stdin and stdout, MCP.
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { testTools, type TestBook } from './brain-test-tools.ts'

const tools = testTools(JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as TestBook)
const send = (m: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)

process.on('SIGTERM', () => process.exit(0))
process.stdin.on('close', () => process.exit(0))

createInterface({ input: process.stdin }).on('line', async line => {
  let m: { id?: number | string; method?: string; params?: Record<string, unknown> }
  try {
    m = JSON.parse(line)
  } catch {
    return
  }
  if (m.id === undefined) return
  const answer = (result: object) => send({ id: m.id, result })
  if (m.method === 'initialize') return answer({ protocolVersion: (m.params?.protocolVersion as string) ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'yapperboard-test', version: '1.0.0' } })
  if (m.method === 'ping') return answer({})
  if (m.method === 'tools/list') return answer({ tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.input })) })
  const tool = m.method === 'tools/call' ? tools.find(t => t.name === m.params?.name) : undefined
  if (!tool) return send({ id: m.id, error: { code: -32601, message: 'Not supported' } })
  const r = await tool.run((m.params?.arguments as Record<string, unknown>) ?? {})
  answer({ content: [{ type: 'text', text: r.text }, ...(r.images ?? []).map(x => ({ type: 'image', data: x.base64, mimeType: x.mime }))], isError: !!r.failed })
})

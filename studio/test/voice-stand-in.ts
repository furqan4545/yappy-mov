// Plays audio.cpp for the tests: it is started the same way, with a server.json, and asked the same way. What it was asked for lies in
// asked.jsonl next to that file. It says say.wav from there. As long as a file named slow is there, it doesn't finish a sentence.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'

const file = process.argv[process.argv.indexOf('--config') + 1]!
const here = (name: string) => join(dirname(file), name)
const config = JSON.parse(readFileSync(file, 'utf8')) as { host: string; port: number; models: [{ family: string }] }
appendFileSync(here('asked.jsonl'), `${JSON.stringify({ started: process.pid, args: process.argv.slice(2), env: Object.keys(process.env), config })}\n`)
createServer((req, res) => {
  let body = ''
  req.on('data', d => (body += d))
  req.on('end', async () => {
    if (req.url === '/health') return res.end('{}')
    const asked = JSON.parse(body) as { reference_text?: string }
    appendFileSync(here('asked.jsonl'), `${JSON.stringify(asked)}\n`)
    while (existsSync(here('slow'))) await new Promise(r => setTimeout(r, 10))
    // As the real one does.
    if (config.models[0].family === 'zonos3' && asked.reference_text !== undefined) return res.writeHead(400).end('{"error":{"message":"reference_text is not an option of zonos3"}}')
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ audio: readFileSync(here('say.wav')).toString('base64') }))
  })
}).listen(config.port, config.host)

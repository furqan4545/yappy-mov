// expo-file-system with the same rules as the real one: overwrite removes the old file, write() finishes later, writeSync() at once.
import fs from 'node:fs'
import path from 'node:path'
import { ios } from './expo.mjs'
const s = x => (typeof x === 'string' ? x.replace('file://', '') : x.p)
export const UploadType = { BINARY_CONTENT: 0, MULTIPART: 1 }
/** What the tests can do to the connection. A hook that never answers is a connection that went quiet. */
export const net = (globalThis.__net ??= { beforeUpload: null, beforeDownload: null, carried: [] })
/** "background" files are carried by iOS, also while the app sleeps, and it is awake again when one is through. The others go with the app's own connection. */
const carry = async (url, o, how) => {
  if (how === 'foreground') return fetch(url, o)
  const res = await ios.line(url, o)
  const all = await res.arrayBuffer()
  ios.wake()
  return new Response(all, { status: res.status })
}
const quiet = signal => new Promise((_, no) => signal?.addEventListener('abort', () => no(Object.assign(new Error('Aborted'), { name: 'AbortError' }))))
export class Directory {
  constructor(...a) { this.p = path.join(...a.map(s)) }
  get uri() { return 'file://' + this.p }
  get exists() { return fs.existsSync(this.p) }
  create() { fs.mkdirSync(this.p, { recursive: true }) }
  delete() { fs.rmSync(this.p, { recursive: true }) }
}
export class File {
  constructor(...a) { this.p = path.join(...a.map(s)) }
  get uri() { return 'file://' + this.p }
  get name() { return path.basename(this.p) }
  get exists() { return fs.existsSync(this.p) }
  get size() { return this.exists ? fs.statSync(this.p).size : 0 }
  get parentDirectory() { return new Directory(path.dirname(this.p)) }
  textSync() { return fs.readFileSync(this.p, 'utf8') }
  create() { if (this.exists) throw new Error('exists'); fs.writeFileSync(this.p, '') }
  async write(t) { await new Promise(r => setTimeout(r, 5)); fs.writeFileSync(this.p, t) }
  writeSync(t) { fs.writeFileSync(this.p, t) }
  async bytes() { return new Uint8Array(fs.readFileSync(this.p)) }
  delete() { fs.unlinkSync(this.p) }
  moveSync(to, o = {}) { if (fs.existsSync(to.p)) { if (!o.overwrite) throw new Error('exists'); fs.unlinkSync(to.p) } fs.renameSync(this.p, to.p); this.p = to.p }
  async move(to, o) { this.moveSync(to, o) }
  async copy(to, o = {}) { if (fs.existsSync(to.p) && !o.overwrite) throw new Error('exists'); fs.copyFileSync(this.p, to.p) }
  async upload(url, o) {
    if (!this.exists) throw new Error('File does not exist')
    net.carried.push([url, o.sessionType])
    o.onProgress?.({ bytesSent: this.size * 0.5, totalBytes: this.size })
    await Promise.race([net.beforeUpload?.(url), ...(net.beforeUpload ? [quiet(o.signal)] : [])])
    const res = await carry(url, { method: o.httpMethod, headers: { ...o.headers, 'content-type': o.mimeType }, body: fs.readFileSync(this.p), signal: o.signal }, o.sessionType)
    o.onProgress?.({ bytesSent: this.size, totalBytes: this.size })
    return { status: res.status, body: await res.text(), headers: {} }
  }
  static createDownloadTask(url, to, o) {
    return {
      downloadAsync: async () => {
        net.carried.push([url, o.sessionType])
        await Promise.race([net.beforeDownload?.(url), ...(net.beforeDownload ? [quiet(o.signal)] : [])])
        const res = await carry(url, { headers: o.headers, signal: o.signal }, o.sessionType)
        if (!res.ok) throw new Error('Unable to download a file: response status ' + res.status)
        fs.writeFileSync(to.p, Buffer.from(await res.arrayBuffer()))
        return to
      },
    }
  }
}
export const Paths = { document: new Directory(process.env.PHONE) }

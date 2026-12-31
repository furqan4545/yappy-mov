// The yapperboard command.
//
//   yapperboard            show the pairing code and wait for voice notes (Ctrl-C stops)
//   yapperboard link       print the pairing link, for a phone without a camera
//   yapperboard check      say what is installed and what is missing
//   yapperboard app        the same without words, for the Mac app, which shows everything in its window
//   yapperboard cloud      run as the paid cloud studio (see docs/cloud.md)
import { execFile } from 'node:child_process'
import { pairingInfo } from './addresses.ts'
import { APP_NAME, VERSION, getPort, homeDir, isCloud, loadPageKey, loadToken, setCloud } from './config.ts'
import { which } from './exec.ts'
import { makePage } from './page.ts'
import { claudeSignedIn, findClaude } from './pipeline/claude.ts'
import { speechModel, speechModelReady } from './pipeline/listen.ts'
import { forgetPhones, pushNews, rememberPhone } from './push.ts'
import { qrTerminal } from './qr.ts'
import { Runner } from './runner.ts'
import { bill, makeServer, type Cloud } from './server.ts'
import { readiness } from './ready.ts'
import { begin, firstVideoWanted, phoneAsleep, phoneLeft, phoneSeen, stopSetup } from './setup.ts'
import { Store } from './store.ts'
import { keepLink } from './link.ts'
import { keepTunnel } from './tunnel.ts'

const command = process.argv[2] ?? 'start'
const tty = !!process.stdout.isTTY && !process.env.NO_COLOR
const bold = (s: string) => (tty ? `\x1b[1m${s}\x1b[0m` : s)
const dim = (s: string) => (tty ? `\x1b[2m${s}\x1b[0m` : s)

const NEEDED: [string, string][] = [
  ['ffmpeg', 'brew install ffmpeg'],
  ['ffprobe', 'brew install ffmpeg'],
  ['whisper-cli', 'brew install whisper-cpp'],
  ['hyperframes', 'npm install -g hyperframes@0.10.7'],
]
const missing = () => NEEDED.filter(([cmd]) => !which(cmd))

async function check(): Promise<boolean> {
  let good = true
  for (const [cmd, how] of NEEDED) {
    const ok = !!which(cmd)
    good &&= ok
    if (cmd !== 'ffprobe') console.log(`${ok ? '✓' : '✗'} ${cmd}${ok ? '' : `   get it with: ${how}`}`)
  }
  if (!isCloud()) {
    const claude = !!findClaude()
    const signedIn = claude && (await claudeSignedIn())
    good &&= signedIn
    console.log(`${signedIn ? '✓' : '✗'} Claude Code${!claude ? '   get it at https://claude.com/claude-code' : signedIn ? '' : '   run claude once and sign in'}`)
  }
  if (isCloud()) {
    const { readSettings } = await import('./cloud/index.ts')
    const { wrong, notes } = readSettings()
    for (const w of wrong) console.log(`✗ ${w}`)
    for (const n of notes) console.log(`– ${n}`)
    good &&= !wrong.length
  }
  console.log(`${speechModelReady() ? '✓' : '–'} speech model${speechModelReady() ? '' : '   574 MB, downloaded the first time'}`)
  return good
}

async function start(inApp = false): Promise<void> {
  const port = getPort()
  const gone = missing()
  if (gone.length) {
    console.error(`${APP_NAME} needs ${gone.map(([c]) => c).join(', ')}:\n${[...new Set(gone.map(([, how]) => `  ${how}`))].join('\n')}`)
    process.exit(1)
  }
  if (!isCloud() && !inApp && !findClaude()) {
    console.error(`${APP_NAME} needs Claude Code on this computer: https://claude.com/claude-code`)
    process.exit(1)
  }
  const token = isCloud() ? '' : loadToken()
  const store = new Store()
  let cloud: Cloud | undefined
  const runner = new Runner(store, {
    parallel: Math.max(1, Number(process.env.YAPPERBOARD_PARALLEL) || 1),
    forget: isCloud(),
    maxUsd: Number(process.env.YAPPERBOARD_MAX_USD) || undefined,
    onDone: v => void pushNews(v),
    onFail: v => {
      // A video that didn't work costs nothing.
      if (cloud && v.owner && v.charged) {
        cloud.refund(v.owner, bill(v))
        store.update(v.id, { charged: false })
      }
      void pushNews(v)
    },
  })
  if (isCloud()) {
    const { makeCloud } = await import('./cloud/index.ts')
    try {
      cloud = await makeCloud({
        forgetUser: (user: string) => {
          for (const v of store.list(user)) {
            runner.cancel(v.id)
            store.remove(v.id)
          }
          forgetPhones(user)
        },
      })
    } catch (e) {
      console.error((e as Error).message)
      process.exit(1)
    }
  }

  let tunnel: string | null = null
  /** Since when nobody outside can reach this computer. 0 while they can. */
  let shut = Date.now()
  let signedIn = isCloud() || (await claudeSignedIn())
  const page = isCloud() ? undefined : makePage({ port, store, status: () => ({ tunnel, outside: tunnel ? 'open' : Date.now() - shut < 60_000 ? 'opening' : 'shut', claude: signedIn, model: speechModelReady(), missing: missing().map(([c]) => c), ...(inApp ? { ready: readiness() } : {}) }) })
  const server = makeServer({ store, runner, token, cloud, local: page, onPushToken: rememberPhone, onPhone: phoneSeen, onPhoneLeft: phoneLeft, onPhoneAsleep: phoneAsleep, firstVideo: firstVideoWanted, readiness: inApp ? readiness : undefined, chooser: inApp })
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(err.code === 'EADDRINUSE' ? `${APP_NAME} is already running (port ${port} is taken).` : err.message)
    process.exit(1)
  })
  await new Promise<void>(resolve => server.listen(port, '0.0.0.0', resolve))
  runner.resume()

  const stop = new AbortController()
  const quit = () => {
    runner.stopAll()
    stopSetup()
    stop.abort()
    server.close()
    server.closeAllConnections()
    // Videos being made are picked up again at the next start.
    setTimeout(() => process.exit(0), 300)
  }
  process.on('SIGINT', quit)
  process.on('SIGTERM', quit)
  // The Terminal window was closed.
  process.on('SIGHUP', quit)

  cleanUp(store)
  setInterval(() => cleanUp(store), 3600_000).unref()

  if (isCloud()) {
    console.log(`${APP_NAME} cloud studio ${VERSION} on port ${port}`)
    void speechModel()
    return
  }

  // Two ways to the same place. The first is our own line, which is always at the same address. Only when that one has been down for two minutes the free
  // tunnel is opened as well: its addresses are given out by Cloudflare at random, and there are days when none of them works.
  const openWay = async () => {
    let line: string | null = null
    let other: string | null = null
    let spare: AbortController | undefined
    let later: ReturnType<typeof setTimeout> | undefined
    const now = () => {
      const before = tunnel
      tunnel = line ?? other
      if (!tunnel && before) shut = Date.now()
      if (tunnel) shut = 0
      if (tunnel && !before) console.log(inApp ? `${new Date().toISOString()} reachable from outside` : 'Your phone can now reach this computer from anywhere.')
      if (!tunnel && before) console.log(`${new Date().toISOString()} not reachable from outside any more`)
    }
    const openSpare = () => {
      spare = new AbortController()
      const { signal } = spare
      void keepTunnel(token, port, url => ((other = signal.aborted ? null : url), now()), signal).catch((e: Error) => console.error(e.message))
    }
    later = setTimeout(openSpare, 120_000)
    stop.signal.addEventListener('abort', () => (clearTimeout(later), spare?.abort()))
    await keepLink({ token, port, store, signal: stop.signal, onLine: url => {
      line = url
      clearTimeout(later)
      if (url) {
        spare?.abort()
        spare = undefined
        other = null
      } else if (!stop.signal.aborted) later = setTimeout(openSpare, 120_000)
      now()
    } })
  }
  if (inApp) {
    loadPageKey()
    // The window belongs to the app. When the app is gone, however that happened, this ends too.
    process.stdin.on('end', quit).on('error', quit).resume()
    begin()
    if (process.env.YAPPERBOARD_TUNNEL !== '0') void openWay().catch((e: Error) => console.error(e.message))
    setInterval(() => void claudeSignedIn().then(ok => (signedIn = ok)), 60_000).unref()
    console.log(`ready on port ${port}`)
    return
  }

  const pageUrl = `http://localhost:${port}/?k=${loadPageKey()}`
  const info = await pairingInfo({ token, port, publicUrl: process.env.YAPPERBOARD_PUBLIC_URL })
  console.log(`\n${bold(`Scan this with ${APP_NAME} on your phone`)}\n\n${qrTerminal(info.qr, { color: tty })}\n`)
  console.log(`${dim('Bigger:')} ${pageUrl}`)
  console.log(`${dim('Videos are kept in')} ${homeDir()}/videos`)
  if (!signedIn) console.log('\nClaude Code isn’t signed in. Open another Terminal window, run claude, and sign in.')
  if (!speechModelReady()) {
    console.log('\nGetting the speech model (574 MB, only this once)…')
    speechModel().then(() => console.log('The speech model is ready.'), (e: Error) => console.log(e.message))
  }
  if (process.env.YAPPERBOARD_TUNNEL === '0') console.log(dim('Only reachable on this network (YAPPERBOARD_TUNNEL=0).'))
  else {
    console.log(dim('Opening the way in from outside…'))
    void openWay().catch((e: Error) => console.log(`${e.message} Recording away from home won’t work until this is fixed; the same Wi-Fi does.`))
  }
  console.log(dim('\nLeave this window open. Ctrl-C stops it.\n'))
  setInterval(() => void claudeSignedIn().then(ok => (signedIn = ok)), 60_000).unref()
  if (process.platform === 'darwin' && tty && process.env.YAPPERBOARD_NO_OPEN !== '1') execFile('/usr/bin/open', [pageUrl], () => {})
}

/**
 * What was never finished goes after 7 days, what was never fully sent after one. Finished videos: our studio removes
 * them after 7 days, your own computer then removes the recording and the work files and keeps the film.
 */
function cleanUp(store: Store): void {
  const day = 86_400_000
  for (const v of store.all()) {
    const age = Date.now() - Date.parse(v.updatedAt)
    if (v.state === 'done' && !isCloud()) {
      if (age > 7 * day) store.clearWork(v.id)
      continue
    }
    if ((v.state !== 'uploading' && v.state !== 'queued' && v.state !== 'working' && age > 7 * day) || (v.state === 'uploading' && age > day)) store.remove(v.id)
  }
}

switch (command) {
  case 'start':
    await start()
    break
  case 'app':
    await start(true)
    break
  case 'cloud':
    setCloud(true)
    await start()
    break
  case 'link':
    console.log((await pairingInfo({ token: loadToken(), port: getPort(), publicUrl: process.env.YAPPERBOARD_PUBLIC_URL })).qr)
    break
  case 'check':
    if (process.argv[3] === 'cloud') setCloud(true)
    process.exit((await check()) ? 0 : 1)
    break
  default:
    console.log(`yapperboard          show the pairing code and wait for voice notes\nyapperboard link     print the pairing link\nyapperboard check    say what is installed and what is missing\nyapperboard cloud    run as the paid cloud studio`)
    process.exit(command === 'help' || command === '--help' || command === '-h' ? 0 : 2)
}

// Lets Node run the app's real code, as on an iPhone: "@/…" and imports without an ending are found, and the phone's own parts are stand-ins.
import { existsSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = new URL('./', import.meta.url)
const src = fileURLToPath(new URL('../../src', here))
const parts = { 'react-native': 'rn', expo: 'expo', 'expo-crypto': 'crypto', 'expo-file-system': 'fs', 'expo-secure-store': 'secure', 'expo-apple-authentication': 'empty', 'react-native-purchases': 'purchases', 'expo-notifications': 'notif', 'expo-constants': 'empty', 'expo-task-manager': 'tm', 'expo-background-task': 'bg', 'expo-network': 'network' }
registerHooks({
  resolve(spec, ctx, next) {
    if (parts[spec]) return { url: new URL(`${parts[spec]}.mjs`, here).href, shortCircuit: true }
    const from = /\/app\/(src|modules)\//.test(ctx.parentURL ?? '')
    const p = spec.startsWith('@/') ? resolve(src, spec.slice(2)) : from && spec.startsWith('.') ? resolve(dirname(fileURLToPath(ctx.parentURL)), spec) : null
    // The app started once more: everything it loads is loaded anew. See restart() in boot.mjs.
    const run = /\?run=\d+$/.exec(ctx.parentURL ?? '')?.[0] ?? ''
    if (p) for (const e of ['', '.ios.ts', '.ts', '.tsx', '/index.ts']) if (existsSync(p + e) && statSync(p + e).isFile()) return { url: new URL(`file://${p + e}`).href + run, format: 'module-typescript', shortCircuit: true }
    return next(spec, ctx)
  },
})

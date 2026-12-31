// Checks who somebody is with Apple or Google, and ends the Apple sign-in when they delete their account.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { SignJWT, createRemoteJWKSet, importPKCS8, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { HttpError } from '../http.ts'
import type { Settings } from './settings.ts'

export type Fetch = typeof fetch

/** The public keys Apple and Google sign with. Fetched when first needed and kept by jose. */
export interface Keys {
  apple: JWTVerifyGetKey
  google: JWTVerifyGetKey
}
export const liveKeys = (): Keys => ({
  apple: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
  google: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
})

const refuse = (who: string) => new HttpError(401, 'sign_in', `${who} couldn’t confirm it’s you. Try signing in again.`)
const off = (who: string) => new HttpError(503, 'sign_in_off', `Signing in with ${who} isn’t set up yet.`)

/** Only a wrong or old token is the person's problem. When Apple or Google can't be reached, say that instead. */
function explain(err: unknown, who: string): HttpError {
  const code = (err as { code?: string }).code ?? ''
  if (/^ERR_(JWT|JWS|JOSE|JWKS_NO_MATCHING|JWKS_MULTIPLE)/.test(code)) return refuse(who)
  console.error(new Date().toISOString(), `${who} sign-in check failed:`, (err as Error).message)
  return new HttpError(503, 'sign_in_down', `${who} isn’t answering right now. Try again in a minute.`)
}

export async function checkApple(s: Settings, keys: Keys, identityToken: unknown, rawNonce: unknown): Promise<{ subject: string; client: string }> {
  if (!s.apple.bundleIds.length) throw off('Apple')
  if (typeof identityToken !== 'string' || typeof rawNonce !== 'string' || rawNonce.length < 16) throw refuse('Apple')
  let claims
  try {
    claims = (await jwtVerify(identityToken, keys.apple, { issuer: 'https://appleid.apple.com', audience: s.apple.bundleIds, algorithms: ['RS256'], requiredClaims: ['sub', 'exp'] })).payload
  } catch (err) {
    throw explain(err, 'Apple')
  }
  // The phone gave Apple the fingerprint of a number it made up, and gives us the number. A stolen token alone is useless.
  if (claims.nonce !== createHash('sha256').update(rawNonce).digest('hex')) throw refuse('Apple')
  return { subject: claims.sub!, client: s.apple.bundleIds.find(b => [claims.aud].flat().includes(b))! }
}

export async function checkGoogle(s: Settings, keys: Keys, idToken: unknown): Promise<string> {
  if (!s.google.clientIds.length) throw off('Google')
  if (typeof idToken !== 'string') throw refuse('Google')
  try {
    const { payload } = await jwtVerify(idToken, keys.google, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: s.google.clientIds, algorithms: ['RS256'], requiredClaims: ['sub', 'exp'] })
    return payload.sub!
  } catch (err) {
    throw explain(err, 'Google')
  }
}

const appleReady = (s: Settings) => !!(s.apple.teamId && s.apple.keyId && s.apple.privateKey)

async function askApple(s: Settings, fetcher: Fetch, path: 'token' | 'revoke', client: string, form: Record<string, string>): Promise<Response> {
  const key = await importPKCS8(s.apple.privateKey, 'ES256')
  const proof = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: s.apple.keyId }).setIssuer(s.apple.teamId).setSubject(client).setAudience('https://appleid.apple.com').setIssuedAt().setExpirationTime('5m').sign(key)
  return fetcher(`https://appleid.apple.com/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: client, client_secret: proof, ...form }).toString(),
    signal: AbortSignal.timeout(8000),
  })
}

/** Trades the one-time code for a token we only keep to be able to end the sign-in later. Null when that fails. */
export async function appleRefreshToken(s: Settings, fetcher: Fetch, client: string, code: unknown): Promise<string | null> {
  if (!appleReady(s) || typeof code !== 'string' || !code) return null
  try {
    const r = await askApple(s, fetcher, 'token', client, { grant_type: 'authorization_code', code })
    if (r.ok) return ((await r.json()) as { refresh_token?: string }).refresh_token ?? null
    console.error(new Date().toISOString(), `Apple didn't take the sign-in code (${r.status}). Check APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY.`)
  } catch (err) {
    console.error(new Date().toISOString(), 'Apple token exchange failed:', (err as Error).message)
  }
  return null
}

/** True when Apple ended the sign-in, or already had. */
export async function endAppleSignIn(s: Settings, fetcher: Fetch, client: string, token: string): Promise<boolean> {
  if (!appleReady(s)) return false
  const r = await askApple(s, fetcher, 'revoke', client, { token, token_type_hint: 'refresh_token' })
  return r.ok
}

// The Apple token is locked with a key from the settings, so a copy of the database alone gives nothing away.

const lockKey = (secret: string) => Buffer.from(hkdfSync('sha256', secret, '', 'yapperboard-apple-token', 32))

export function seal(secret: string, text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', lockKey(secret), iv)
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64')
}

export function unseal(secret: string, sealed: string): string {
  const b = Buffer.from(sealed, 'base64')
  const d = createDecipheriv('aes-256-gcm', lockKey(secret), b.subarray(0, 12))
  d.setAuthTag(b.subarray(-16))
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8')
}

import { randomUUID as u, randomBytes } from 'node:crypto'
export const randomUUID = () => u()
export const getRandomBytes = n => new Uint8Array(randomBytes(n))
export const getRandomValues = a => (a.set(randomBytes(a.length)), a)
// Not secret here: what boot.mjs puts on the notice board is only written another way.
export const AESEncryptionKey = { import: async () => null }, AESSealedData = { fromCombined: s => s }, aesDecryptAsync = async s => Buffer.from(s, 'base64')

import { createHash } from 'node:crypto'
export const CryptoDigestAlgorithm = { SHA256: 'sha256' }
export const digest = async (_a, b) => { const h = createHash('sha256').update(Buffer.from(b.buffer ?? b)).digest(); return h.buffer.slice(h.byteOffset, h.byteOffset + h.length) }

// The 3D world for the tests of hands and bodies.
// The drawing file runs here without a browser: only the numbers are looked at, no picture is made.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gsap } from 'gsap'
import { KIT_DIR } from '../src/config.ts'

export type Any = any
// @ts-expect-error three.js comes without a description of its types
export const THREE: Any = await import('three')
export const g = globalThis as Any
const ctx: Any = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}), set: () => true })
g.window = g
g.location ??= { search: '' }
g.addEventListener = () => {}
g.THREE = THREE
g.gsap = gsap
g.YAP_WORDS = {}
g.__timelines = {}
g.getComputedStyle = () => ({ getPropertyValue: () => '' })
g.document = {
  createElement: () => ({ style: {}, getContext: () => ctx, width: 1, height: 1, append() {}, setAttribute() {} }),
  querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, documentElement: { style: {} }, body: { style: {}, append() {} }, fonts: { ready: Promise.resolve() },
}
for (const f of ['kit.js', '3d.js']) (0, eval)(readFileSync(join(KIT_DIR, 'lib', f), 'utf8'))

export const stage = () => { const w = g.Kit.stage3d('scene1', { light: 'day', length: 5 }); w.global0 = 0; return w }
export const two = (w: Any, gap = 1.05, o: Any = {}) => [w.person({ at: [-gap / 2, 0], turn: 90 }), w.person({ at: [gap / 2, 0], turn: -90, ...o })]
export const at = (o: Any) => o.getWorldPosition(new THREE.Vector3())
export const palm = (p: Any, side: 'L' | 'R') => new THREE.Vector3(0, 0.07, 0).applyMatrix4(p.hands[side === 'L' ? 0 : 1].matrixWorld)

/** Goes through the scene 120 times a second and gives the biggest sudden change of speed of the things and hands, in mm. */
export function worst(w: Any, seconds = 4.4) {
  let max = 0
  const seen = new Map<string, Any[]>()
  for (let i = 0; i < seconds * 120; i++) {
    w.seek(i / 120)
    const now: [string, Any][] = [...w.goods.values()].map((q: Any, n: number) => [`thing${n}`, at(q.g)])
    w.people.forEach((p: Any, n: number) => now.push([`L${n}`, palm(p, 'L')], [`R${n}`, palm(p, 'R')]))
    for (const [k, v] of now) {
      assert.ok(Number.isFinite(v.x + v.y + v.z), `${k} is nowhere at ${i / 120}`)
      const h = seen.get(k) ?? []
      if (h.length === 2) max = Math.max(max, v.clone().sub(h[1]!).sub(h[1]!.clone().sub(h[0]!)).length() * 1000)
      seen.set(k, [...h, v].slice(-2))
    }
  }
  return max
}

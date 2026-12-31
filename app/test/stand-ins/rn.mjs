const ls = new Set()
export const AppState = { currentState: 'active', addEventListener: (_e, f) => (ls.add(f), { remove: () => ls.delete(f) }), go(s) { this.currentState = s; for (const f of ls) f(s) }, forget: () => ls.clear() }
export const Platform = { OS: 'ios', select: o => o.ios }
// Written down by plugins/phone-model.js before the app starts.
export const Settings = { get: k => (k === 'phoneModel' ? 'iPhone18,2' : undefined) }

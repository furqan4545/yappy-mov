const ls = new Set()
export const getNetworkStateAsync = async () => ({ isConnected: true })
export const addNetworkStateListener = f => (ls.add(f), { remove: () => ls.delete(f) })
/** Airplane mode on and off. */
export const network = (isConnected, type) => { for (const f of ls) f({ isConnected, type }) }

// Does an answer have the form that was asked for? On its own, because the Mac app needs it too, and that has nothing of the paid studio in it.

/** Says what is wrong with a tool call, or nothing. Streamed calls reach us unchecked. */
export function misfit(schema: Record<string, unknown>, value: unknown, at = 'input'): string | null {
  const types = [schema.type].flat().filter(Boolean) as string[]
  const is = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' && Number.isInteger(value) ? 'integer' : typeof value
  if (types.length && !types.includes(is) && !(is === 'integer' && types.includes('number'))) return `${at} must be ${types.join(' or ')}`
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return `${at} must be one of ${schema.enum.join(', ')}`
  if (is === 'array') {
    const list = value as unknown[]
    if (list.length < Number(schema.minItems ?? 0)) return `${at} needs at least ${schema.minItems}`
    for (const [k, v] of list.entries()) {
      const bad = schema.items ? misfit(schema.items as Record<string, unknown>, v, `${at}[${k}]`) : null
      if (bad) return bad
    }
  }
  if (is === 'object') {
    const o = value as Record<string, unknown>
    const known = (schema.properties ?? {}) as Record<string, Record<string, unknown>>
    for (const k of (schema.required as string[] | undefined) ?? []) if (!(k in o)) return `${at}.${k} is missing`
    for (const [k, v] of Object.entries(o)) {
      const bad = known[k] ? misfit(known[k], v, `${at}.${k}`) : null
      if (bad) return bad
    }
  }
  return null
}

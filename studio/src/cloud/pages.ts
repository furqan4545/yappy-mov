// The texts the App Store and Google Play ask for, as plain web pages.
import legal from './legal.json' with { type: 'json' }

export type Page = 'privacy' | 'terms' | 'delete'
const texts = legal as Record<Page, { kind: string; parts: string[] }[]>
const esc = (t: string) => t.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** Blanks that docs/privacy.md and docs/terms.md still have. */
export const legalBlanks = (): string[] => [...new Set(JSON.stringify(texts).match(/CONTACT_EMAIL|COMPANY_NAME|COMPANY_ADDRESS/g) ?? [])]

export const LEGAL: Record<string, Page> = { '/privacy': 'privacy', '/terms': 'terms', '/delete-account': 'delete' }
export const pageHeaders = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" }

export function legalPage(page: Page): string {
  const tag: Record<string, string> = { title: 'h1', head: 'h2', item: 'li', text: 'p' }
  const body = texts[page].map(b => `<${tag[b.kind]}>${b.parts.map((t, i) => (i % 2 ? `<b>${esc(t)}</b>` : esc(t))).join('')}</${tag[b.kind]}>`).join('\n')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(texts[page][0]?.parts.join('') ?? '')}</title>
<style>:root{color-scheme:light dark}body{font:17px/1.55 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:2.5rem 1.25rem 5rem}h1{font-size:2rem;line-height:1.15}h2{font-size:1.2rem;margin-top:2.2rem}li{margin:.6rem 0 .6rem 1.1rem}</style>
${body}</html>`
}

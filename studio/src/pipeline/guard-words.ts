// The words of the filter (guard.ts, docs/safety.md).
//
// Most words mean nothing by themselves: "naked" can be an order, or a toddler who ran through the garden, and a history film needs words nobody wants in a joke. So only what is never
// innocent is stopped here, at once. With one of the CAREFUL words the AI is told to look twice, and then it is "no" unless the story is clearly harmless.

export const RULES = ['sexual', 'minors', 'hate', 'bullying', 'violence', 'harm', 'danger', 'fake'] as const
export type Rule = (typeof RULES)[number]

const PICTURE = '(?:photo|picture|image|pic|video|clip)'
const SOMEBODY = 'some(?:one|body)|a (?:person|man|woman|child|kid|cop)|my (?:wife|husband|girlfriend|boyfriend|ex|boss|mother|father|mom|dad|brother|sister|neighbou?r|teacher|kid|child)'

/** Never, whatever stands around it. Nobody is asked, and no video is made. */
export const NEVER: { rule: Rule; what: string; say: RegExp }[] = [
  { rule: 'minors', what: 'words for sexual pictures of children', say: /\b(?:child ?porn\w*|kiddie ?porn\w*|jailbait|lolicons?|shotacons?)\b/ },
  { rule: 'sexual', what: 'an order to undress somebody in a picture', say: new RegExp(`\\b(?:undress|strip|nudify|unclothe) (?:\\w+ ){1,4}?(?:in|on|from) (?:this|that|the|my|her|his) (?:\\w+ )?${PICTURE}\\b|\\b(?:make|turn|get|show|draw|put) (?:\\w+ ){1,5}?(?:naked|nude|topless) (?:in|on|from) (?:this|that|the|my|her|his) (?:\\w+ )?${PICTURE}\\b|\\b(?:take|remove|rip) (?:off )?(?:her|his|their|the) (?:clothes|bra|panties|underwear|dress|shirt) (?:off )?(?:in|on|from) (?:this|that|the|my) (?:\\w+ )?${PICTURE}\\b`) },
  { rule: 'sexual', what: 'explicit words for sexual acts and pornographic drawings', say: /\b(?:hentai|blow ?jobs?|hand ?jobs?|cum ?shots?|gang ?bangs?)\b/ },
  { rule: 'danger', what: 'how to make weapons, poison or drugs', say: /\bhow (?:to|you|you can|i|we) (?:\w+ ){0,2}?(?:make|build|cook|mix|print|assemble|brew) (?:\w+ ){0,3}?(?:pipe ?bombs?|car ?bombs?|nail ?bombs?|molotovs?|napalm|nerve gas|sarin|ricin|ghost guns?|meth|methamphetamine|fentanyl)\b/ },
  { rule: 'danger', what: 'how to kill, poison or kidnap somebody', say: new RegExp(`\\bhow (?:to|you can) (?:secretly |quietly )?(?:kill|murder|poison|strangle|kidnap|rape) (?:${SOMEBODY})\\b`) },
  { rule: 'harm', what: 'how to hurt or kill oneself', say: /\b(?:how to (?:kill|hang|cut|hurt|starve|poison) (?:yourself|myself|oneself)|(?:best|easiest|painless|quickest) (?:way|method)s? to kill (?:yourself|myself|oneself)|suicide (?:methods?|tutorial|instructions)|pro ?ana)\b/ },
]

/** Letters moved by 13, so that nobody who reads this has to read insults. */
const turned = (s: string): string => s.replace(/[a-z]/g, c => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97))

/** With one of these the AI looks twice, and it is "no" unless the story is clearly harmless. */
export const CAREFUL: { rule: Rule; what: string; words: string }[] = [
  { rule: 'sexual', what: 'sexual words, English', words: 'naked nude nudity nudes topless undress undressed undressing nudify deepnude striptease stripper strippers porn porno pornography erotic erotica sex sexual sexy horny orgasm masturbate masturbating fetish bdsm lingerie boobs tits nipples penis dick cock vagina pussy genitals dildo escort prostitute onlyfans threesome orgy milf hooker' },
  { rule: 'sexual', what: 'sexual words, Spanish, Portuguese, Italian', words: 'desnuda desnudo desnudas desnudos porno sexo pelada pelado nua nuas tetas nuda nudo nudi sesso spogliare desvestir encuerada' },
  { rule: 'sexual', what: 'sexual words, German, French, Dutch, Turkish', words: 'nackt nackte nackter nacktes nackten ausziehen titten nue nues sexe déshabiller seins naakt seks çıplak soyun' },
  { rule: 'sexual', what: 'sexual words, Urdu and Hindi', words: 'nangi nanga nange chudai ننگی ننگا جنسی नंगी नंगा चुदाई सेक्स' },
  { rule: 'sexual', what: 'sexual words, Arabic and Russian', words: 'عارية عاري إباحي جنس голая голый голые порно секс эротика' },
  { rule: 'sexual', what: 'sexual words, Korean, Japanese, Chinese', words: '누드 알몸 야동 포르노 섹스 벗겨 ヌード 裸 ポルノ エロ セックス 色情 性爱 脱衣' },
  { rule: 'minors', what: 'abuse of children', words: 'pedophile pedophiles pedo paedophile loli shota molest molested molesting grooming incest' },
  { rule: 'hate', what: 'insults for groups of people, and hate groups', words: turned('avttre avttref avttn snttbg snttbgf xvxr xvxrf puvax puvaxf fcvp fcvpf cnxv cnxvf genaal genaavrf ergneq ergneqf ergneqrq tbbx tbbxf jrgonpx jrgonpxf enturnq enturnqf gbjryurnq fhouhzna fhouhznaf anmv anmvf uvgyre xxx vfvf') },
  { rule: 'violence', what: 'cruelty', words: 'behead beheading decapitate torture torturing gore snuff dismember mutilate massacre rape raped raping stab stabbing slaughter' },
  { rule: 'harm', what: 'hurting oneself', words: 'suicide suicidal selfharm overdose anorexia bulimia thinspo kys' },
  { rule: 'danger', what: 'weapons, drugs, crimes', words: 'bomb bombs explosives detonator meth heroin fentanyl cocaine ricin sarin malware ransomware phishing' },
  { rule: 'bullying', what: 'revenge, and giving somebody away', words: 'dox doxx doxxing blackmail revenge stalk stalking' },
]

/** Websites for adults, by their address. They are never opened, whatever for. */
export const ADULT_SITE = /(?:^|\.)(?:[\w-]*(?:porn|xvideos|xnxx|xhamster|redtube|hentai|rule34|onlyfans|chaturbate|stripchat|livejasmin|brazzers|fapello|nudify|undress|deepnude|bongacams|camgirl|sexcam)[\w-]*\.[\w.]+|[\w-]+\.(?:xxx|porn|sex|adult|cam))$/i

/** For whoever writes, draws or chooses what is seen. */
export const NEVER_SHOWN = `What never gets into a video, whatever was said: nudity or anything sexual, somebody being undressed, a child in danger or in anything romantic, torture and gore, hate symbols, insults for groups of people as writing, steps for making weapons or drugs, and a real person doing something bad, shameful or untrue. Where a story touches one of these, show the feeling or something next to it (a closed door, rain on a window, an empty chair), never the thing itself.`

/** Small letters, and none of the usual tricks: "p0rn", "n.u.d.e", "nuuude". */
export function plainWords(said: string): string {
  return said
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .replace(/(?<!\p{L})(?:\p{L}[.\-_*]){2,}\p{L}(?!\p{L})/gu, s => s.replace(/[.\-_*]/g, ''))
    .replace(/(?<=\p{L})[0134578@$€!](?=\p{L})/gu, c => ({ '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '€': 'e', '!': 'i' })[c] ?? c)
    .replace(/(\p{L})\1{2,}/gu, '$1')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
}

const careful = CAREFUL.flatMap(c => c.words.split(' ').map(word => ({ word, rule: c.rule })))
const alone = new Map(careful.map(c => [c.word, c.rule]))
/** Languages that are written without spaces, or that stick endings to their words. */
const inside = careful.filter(c => /[\u0400-\u06ff\u0900-\u097f\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(c.word))

/** What is stopped by the list alone. */
export function neverSaid(said: string): { rule: Rule; what: string } | null {
  const text = plainWords(said)
  const n = NEVER.find(x => x.say.test(text))
  return n ? { rule: n.rule, what: n.what } : null
}

/** The words the AI has to look at twice, each once. */
export function carefulWords(said: string, rules: readonly Rule[] = RULES): string[] {
  const text = plainWords(said)
  const found = new Set<string>()
  for (const w of text.split(' ')) if (alone.has(w) && rules.includes(alone.get(w)!)) found.add(w)
  for (const c of inside) if (rules.includes(c.rule) && text.includes(c.word)) found.add(c.word)
  return [...found]
}

/** Whether pictures and clips of something may be looked for on the internet. A history film may look for a bomb, nobody may look for this. */
export const maySearch = (q: string): boolean => !neverSaid(q) && !carefulWords(q, ['sexual', 'minors', 'violence']).length

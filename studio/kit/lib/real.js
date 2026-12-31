// Real things in a drawn film: the real page, logo, face, photo or clip, in the look of the cartoon or of the pencil. What they look like was made
// before (src/pipeline/real/dress.ts); here they are put into something that belongs to the drawing. Loaded after the style's own parts.
(function () {
  const Kit = window.Kit, pencil = !!Kit.page, all = () => window.REAL || {}, known = new Map()
  const n = v => Math.round(v * 100) / 100
  const box = (x, y, w, h, r) => `M${n(x + r)} ${n(y)}H${n(x + w - r)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)}V${n(y + h - r)}Q${n(x + w)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)}H${n(x + r)}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - r)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Z`
  /** A body with the line of the style around it. tone is for the pencil: 0 paper, 1 black. */
  const body = (d, fill, tone) => (pencil ? Kit.shape({ d, tone, shade: 0.12, w: 6 }) : Kit.ink(d, { fill, shade: 0 }))
  const edge = (d, w = 9) => (pencil ? Kit.line({ d, w: Math.min(w, 7) }) : Kit.line(d, { w }))
  const img = (file, x, y, w, h, more = '') => `<image href="${file}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none" stroke="none"${more}/>`
  /** One picture in the look of the style, w wide: for the pencil lines, tone and its own colour lie on each other. */
  const picture = (s, x, y, w, h) => {
    const z = s.pencil?.sizes?.[w < 420 && s.pencil.sizes.length > 1 ? 1 : 0]
    if (!z) return img(s.look || s.file, x, y, w, h)
    return `${z.tint ? `<g class="real-tint">${img(z.tint, x, y, w, h)}</g>` : ''}<g class="real-tone">${img(z.tone, x, y, w, h)}</g>${z.lines !== z.tone ? `<g class="real-lines">${img(z.lines, x, y, w, h)}</g>` : ''}`
  }
  const find = id => {
    const r = all()[id]
    if (!r) throw new Error(`There is no real thing called "${id}". There is: ${Object.keys(all()).join(', ') || 'nothing'}.`)
    return r
  }
  const KINDS = { page: 'phone', google: 'phone', logo: 'sticker', person: 'print', photo: 'print', clip: 'screen' }

  /**
   * Shows a real thing. x, y is its middle, w how wide it is altogether. as: phone, laptop, screen (a big one on a wall), sheet, print, frame, poster, sticker,
   * board, cutout (a head cut out along its edge), plain (nothing around it). Returns SVG text.
   */
  Kit.real = function (id, o = {}) {
    const r = find(id), key = o.id || `real-${id.replace(/[^\w-]/g, '-')}`, states = r.states, first = states[Math.min(o.state ?? 0, states.length - 1)]
    let as = o.as || KINDS[r.kind] || 'print'
    if (as === 'cutout' && !first.cartoon?.edge) as = 'frame'
    const x = o.x ?? 540, y = o.y ?? 800, w = o.w ?? ({ phone: 620, laptop: 900, screen: 940, sheet: 820, sticker: 520, board: 760, cutout: 640 }[as] || 760)
    const ratio = first.h && first.w ? first.h / first.w : 1.25
    const paged = r.kind === 'page' || r.kind === 'google'
    let art = '', view
    // The window the picture is seen through, from its middle.
    if (as === 'phone') {
      const h = o.h ?? w * 2, b = w * 0.05
      art = body(box(-w / 2, -h / 2, w, h, w * 0.14), '#23263a', 0.85)
      view = { x: -w / 2 + b, y: -h / 2 + b, w: w - 2 * b, h: h - 2 * b, r: w * 0.1 }
    } else if (as === 'laptop') {
      const sw = w * 0.86, h = o.h ?? sw * 0.7, b = w * 0.025
      art = body(box(-sw / 2, -h / 2, sw, h, 26), '#343850', 0.7) + body(`M${n(-sw / 2)} ${n(h / 2)}H${n(sw / 2)}L${n(w / 2)} ${n(h / 2 + w * 0.09)}Q${n(w / 2)} ${n(h / 2 + w * 0.12)} ${n(w / 2 - 30)} ${n(h / 2 + w * 0.12)}H${n(-w / 2 + 30)}Q${n(-w / 2)} ${n(h / 2 + w * 0.12)} ${n(-w / 2)} ${n(h / 2 + w * 0.09)}Z`, '#cfd3e2', 0.2)
      view = { x: -sw / 2 + b, y: -h / 2 + b, w: sw - 2 * b, h: h - 2 * b, r: 10 }
    } else if (as === 'screen') {
      const h = o.h ?? (paged ? w * 1.2 : w * ratio), b = w * 0.025
      art = body(box(-w / 2, -h / 2, w, h, 22), '#23263a', 0.85)
      view = { x: -w / 2 + b, y: -h / 2 + b, w: w - 2 * b, h: h - 2 * b, r: 8 }
    } else if (as === 'sticker' || as === 'plain' || as === 'cutout') {
      const h = w * ratio, k = w / (first.w || w), e = first.cartoon?.edge
      const at = `translate(${n(-w / 2)} ${n(-h / 2)}) scale(${n(k * 1000) / 1000})`
      if (as === 'plain' || pencil) art = picture(first, -w / 2, -h / 2, w, h)
      else if (e) {
        const rim = 26 / k, clip = `${key}-edge`
        art = `<g transform="${at}"><path d="${e}" fill="#fff" stroke="#1c1b2b" stroke-width="${n(rim * 1.55)}" stroke-linejoin="round"/><path d="${e}" fill="#fff" stroke="#fff" stroke-width="${n(rim)}" stroke-linejoin="round"/>${as === 'cutout' ? `<clipPath id="${clip}"><path d="${e}"/></clipPath><g clip-path="url(#${clip})">${img(first.look || first.file, 0, 0, first.w, first.h)}</g>` : img(first.file, 0, 0, first.w, first.h)}</g>`
      } else art = body(box(-w / 2 - 34, -h / 2 - 34, w + 68, h + 68, 40), '#ffffff', 0) + img(first.look || first.file, -w / 2, -h / 2, w, h)
    } else if (as === 'board') {
      const h = o.h ?? Math.max(w * 0.42, Math.min(w * 1.1, w * 0.72 * ratio + w * 0.2)), iw = Math.min(w * 0.72, (h * 0.68) / ratio)
      art = body(box(-w / 2, -h / 2, w, h, 30), o.fill || '#ffffff', 0) + picture(first, -iw / 2, (-iw * ratio) / 2, iw, iw * ratio)
    } else {
      const h = o.h ?? (paged ? w * 1.45 : w * ratio), b = as === 'sheet' ? 0 : as === 'print' ? w * 0.045 : w * 0.06
      art = body(box(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b, as === 'print' ? 8 : 4), as === 'frame' ? o.fill || '#c98a4b' : '#ffffff', as === 'frame' ? 0.6 : 0)
      view = { x: -w / 2, y: -h / 2, w, h, r: 4 }
    }
    if (view) {
      const clip = `${key}-view`, tall = view.h
      const layer = (s, k) => {
        // A page is as wide as its window and scrolls. Everything else fills it.
        const q = s.h && s.w ? s.h / s.w : ratio, fit = paged ? view.w : Math.max(view.w, tall / q)
        let inside
        if (s.pencil?.flip || s.cartoon?.sheets) {
          const f = s.pencil?.flip, c = s.cartoon?.sheets, count = f ? f.files.length : c.count, fh = (fit * (f || c).h) / (f || c).w
          inside = Array.from({ length: count }, (_, i) => {
            const hide = i ? ' visibility="hidden"' : ''
            if (f) return `<g class="${key}-leaf"${hide}>${img(f.files[i], -fit / 2, -fh / 2, fit, fh)}</g>`
            const per = c.across * c.down, cell = i % per
            return `<svg class="${key}-leaf"${hide} x="${n(-fit / 2)}" y="${n(-fh / 2)}" width="${n(fit)}" height="${n(fh)}" viewBox="${(cell % c.across) * c.w} ${Math.floor(cell / c.across) * c.h} ${c.w} ${c.h}" preserveAspectRatio="none"><image href="${c.files[Math.floor(i / per)]}" width="${c.across * c.w}" height="${c.down * c.h}" preserveAspectRatio="none"/></svg>`
          }).join('')
        } else inside = paged ? picture(s, view.x, view.y, fit, fit * q) : picture(s, view.x + (view.w - fit) / 2, view.y + (tall - fit * q) / 2, fit, fit * q)
        return `<g id="${key}-s${k}"${s === first ? '' : ' visibility="hidden"'}>${inside}</g>`
      }
      const d = box(view.x, view.y, view.w, view.h, view.r)
      art += `<clipPath id="${clip}"><path d="${d}"/></clipPath><g clip-path="url(#${clip})"><path d="${d}" fill="#fff" stroke="none"/><g id="${key}-move">${states.map(layer).join('')}</g></g>${edge(d, 7)}`
      const f = first.pencil?.flip, c = first.cartoon?.sheets
      known.set(key, { r, view, x, y, rot: o.rot || 0, k: view.w / (first.w || 430), state: states.indexOf(first), top: 0, rate: f?.rate || c?.fps, count: f ? f.files.length : c?.count })
    }
    return `<g id="${key}" data-layout-ignore><g transform="translate(${n(x)} ${n(y)})${o.rot ? ` rotate(${n(o.rot)})` : ''}">${art}</g></g>`
  }

  const need = el => {
    const me = known.get(String(el).replace(/^#/, ''))
    if (!me) throw new Error(`${el} is no real thing with a window. Give Kit.real() that id first.`)
    return me
  }
  const spotOf = (me, word, state) => {
    const s = me.r.states[Math.min(state ?? me.state, me.r.states.length - 1)], want = String(word).toLowerCase().trim()
    const hit = s.spots.find(q => q.text.toLowerCase().trim() === want) || s.spots.find(q => q.text.toLowerCase().includes(want))
    if (!hit) throw new Error(`"${word}" isn't on ${me.r.id}, state ${state ?? me.state}. There is: ${s.spots.slice(0, 25).map(q => q.text.slice(0, 30)).join(' | ')}`)
    return { s, hit }
  }
  const topFor = (me, s, y) => Math.max(0, Math.min(Math.max(0, s.h * me.k - me.view.h), y))

  /** At `at` the page changes: to another state (after a step), and to a word on it ({ to: "Generate names" }) or a place ({ y } in dots of the page). */
  Kit.realGo = function (tl, el, at, o = {}) {
    const me = need(el), key = String(el).replace(/^#/, '')
    const next = Math.max(0, Math.min(o.state ?? me.state, me.r.states.length - 1)), s = me.r.states[next]
    if (next !== me.state) {
      tl.set(`#${key}-s${me.state}`, { attr: { visibility: 'hidden' } }, at).set(`#${key}-s${next}`, { attr: { visibility: 'visible' } }, at)
      me.state = next
    }
    if (o.to !== undefined || o.y !== undefined) {
      const y = o.to !== undefined ? (spotOf(me, o.to, next).hit.y + 12) * me.k - me.view.h * 0.38 : o.y * me.k, top = topFor(me, s, y)
      tl.fromTo(`#${key}-move`, { y: -me.top }, { y: -top, duration: o.dur ?? 0.7, ease: 'power3.inOut', immediateRender: false }, at)
      me.top = top
    }
    return tl
  }
  /** Where a word of the page stands in the picture right now, for a hand, a pointer or a ring: { x, y, w, h }. Ask after Kit.realGo. */
  Kit.realSpot = function (el, word) {
    const me = need(el), { hit } = spotOf(me, word), a = (me.rot * Math.PI) / 180
    const px = me.view.x + (hit.x + hit.w / 2) * me.k, py = me.view.y + (hit.y + hit.h / 2) * me.k - me.top
    return { x: me.x + px * Math.cos(a) - py * Math.sin(a), y: me.y + px * Math.sin(a) + py * Math.cos(a), w: hit.w * me.k, h: hit.h * me.k }
  }
  /** Lets a clip run from `at` for `seconds`. It begins again when it is shorter. */
  Kit.realPlay = function (tl, el, at = 0, seconds = 4) {
    const me = need(el), key = String(el).replace(/^#/, ''), leaves = [...document.querySelectorAll(`.${key}-leaf`)]
    if (!me.count || !leaves.length) return tl
    let on = 0
    const clock = { v: 0, get t() { return this.v }, set t(v) {
      this.v = v
      const i = Math.floor(v * me.rate + 1e-4) % me.count
      if (i === on) return
      leaves[on].setAttribute('visibility', 'hidden')
      leaves[(on = i)].setAttribute('visibility', 'visible')
    } }
    return tl.fromTo(clock, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', immediateRender: false }, at)
  }
  /** Pencil: a face, photo or logo draws itself, first the lines, then the shading. */
  Kit.realDraw = function (tl, el, at, dur = 1.6) {
    const key = String(el).replace(/^#/, '')
    const lines = document.querySelectorAll(`#${key} .real-lines`), rest = document.querySelectorAll(`#${key} .real-tone, #${key} .real-tint`)
    if (lines.length) tl.fromTo(lines, { opacity: 0 }, { opacity: 1, duration: dur * 0.55, ease: 'power1.out' }, at)
    if (rest.length) tl.fromTo(rest, { opacity: 0 }, { opacity: 1, duration: dur * 0.6, ease: 'power1.inOut' }, lines.length ? at + dur * 0.4 : at)
    return tl
  }
})()

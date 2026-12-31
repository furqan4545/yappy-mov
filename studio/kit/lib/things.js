// More 2D things for the moving stage, drawn from shapes with the parts and the material of explainer.js: what is ordered, paid, carried,
// filed and thrown away. Like every part: 0,0 is the middle of the foot, and Kit.things says how big each one is at scale 1.
;(function () {
  const Kit = window.Kit
  const { form, flat, line, words, box, oval, blob, poly } = Kit
  const { many } = Kit._
  const pic = (file, x, y, w, h) => (file ? `<image href="${file}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>` : '')
  const CARD = '#cf9f68'

  /** A parcel. logo: the file of a real logo on its label. open: 0 to 1, the lid. */
  Kit.parcel = Kit.part('parcel', { fill: CARD, logo: '', open: 0 }, s => {
    const f = s.fill
    const up = s.open
    const lid = up > 0.02
      ? form(poly([[-300, -372], [-20, -372], [-40 - 150 * up, -372 - 120 * up], [-300 - 130 * up, -372 - 90 * up]], 6), [f, 10]) + form(poly([[300, -372], [20, -372], [40 + 150 * up, -372 - 120 * up], [300 + 130 * up, -372 - 90 * up]], 6), [f, 14])
      : form(poly([[-300, -368], [-252, -432], [252, -432], [300, -368]], 8), [f, 16], { spray: 0.3 }) + line([[-276, -400], [276, -400]], 4, [f, -30], { straight: true }) + flat(poly([[-44, -368], [-38, -432], [38, -432], [44, -368]]), [f, 44], { opacity: 0.85 })
    return {
      art: lid + form(box(-306, -372, 612, 372, 12), f) + (up > 0.02 ? '' : flat(box(-44, -372, 88, 96, [0, 0, 8, 8]), [f, 44], { opacity: 0.85 })) +
        form(box(-150, -246, 300, 164, 10), '#ffffff', { spray: 0, edge: 5 }) + (s.logo ? pic(s.logo, -132, -236, 264, 144) : many(3, k => flat(box(-122, -216 + k * 38, k === 2 ? 130 : 244, 16, 8), ['ink', 55]))),
      shadow: { w: 660 },
    }
  })

  /** A tub of yogurt with a strawberry on it. empty: only where one should be. */
  Kit.tub = Kit.part('tub', { fill: '#fff6ee', lid: '#e0455a', empty: 0 }, s => {
    const body = poly([[-136, -234], [136, -234], [112, 0], [-112, 0]], 16)
    if (s.empty > 0.5) return `<path d="${body}" fill="none" stroke="#b9b3a7" stroke-width="7" stroke-dasharray="20 16" stroke-linecap="round"/><path d="${box(-150, -272, 300, 40, 14)}" fill="none" stroke="#b9b3a7" stroke-width="7" stroke-dasharray="20 16"/>`
    const berry = form(blob([[0, -42], [-46, -88], [-50, -128], [-22, -146], [0, -138], [22, -146], [50, -128], [46, -88]]), s.lid, { edge: 9 }) +
      flat(blob([[0, -134], [-34, -156], [-12, -152], [0, -174], [12, -152], [34, -156]]), 'leaf') + [[-22, -112], [2, -98], [24, -114], [-8, -76], [14, -72]].map(([x, y]) => flat(oval(x, y, 3.4, 5), '#ffe3b0')).join('')
    return { art: form(body, s.fill, { inside: flat(box(-160, -34, 320, 40), s.lid) }) + berry + form(box(-150, -274, 300, 44, 14), s.lid) + flat(box(-150, -240, 300, 9), [s.lid, -26]), shadow: { w: 260 } }
  })

  /** A bundle of banknotes with a paper band. */
  Kit.cash = Kit.part('cash', { fill: '#79b286', sign: '$' }, s => {
    const f = s.fill
    return {
      art: form(poly([[-300, -96], [-232, -196], [300, -196], [240, -96]], 8), [f, 12], {
          inside: line([[-262, -110], [-206, -182], [270, -182], [222, -110], [-262, -110]], 6, [f, -26], { straight: true }) + `<g transform="translate(16 -146) scale(1 .5) skewX(-20)">${flat(oval(0, 0, 58), [f, 46])}${words(0, 30, 86, s.sign, [f, -52], { weight: 800 })}</g>`,
        }) +
        form(box(-302, -98, 544, 98, 8), f, { inside: many(6, k => line([[-320, -84 + k * 15], [260, -84 + k * 15]], 3.4, [f, -30], { straight: true })) }) +
        form(poly([[240, -96], [300, -196], [300, -96], [240, 0]], 6), [f, -16]) +
        form(poly([[-190, 0], [-190, -98], [-128, -196], [-24, -196], [-82, -98], [-82, 0]], 4), '#f6e7bf', { spray: 0.3 }),
      shadow: { w: 600 },
    }
  })

  /** A waste bin. Things fall in behind its front. */
  Kit.bin = Kit.part('bin', { fill: '#59636f' }, s => ({
    art: flat(oval(0, -596, 262, 34), [s.fill, -48]) + form(poly([[-256, -590], [256, -590], [196, 0], [-196, 0]], 22), s.fill, {
      inside: many(9, k => line([[-216 + k * 54, -560], [(-216 + k * 54) * 0.77, -34]], 13, [s.fill, -24], { straight: true })),
    }) + form(box(-276, -622, 552, 46, 23), [s.fill, 14]),
    shadow: { w: 460 },
  }))

  /** A ring binder full of paper. */
  Kit.folder = Kit.part('folder', { fill: '#3b4252', label: '' }, s => ({
    art: form(box(-196, -640, 420, 610, 6), '#ffffff', { edge: 6 }) + many(5, k => line([[214, -622 + k * 3], [214 + k * 5, -40]], 3, ['ink', 60], { straight: true })) + form(box(-250, -660, 440, 660, 16), s.fill) + form(box(-250, -660, 112, 660, [16, 0, 0, 16]), [s.fill, -14]) +
      form(box(-228, -560, 68, 220, 8), '#fbf7ee', { spray: 0, edge: 4 }) + many(3, k => flat(box(-216, -536 + k * 52, 44, 12, 6), ['ink', 40])) + flat(oval(-194, -150, 26), '#c9cfd6') + flat(oval(-194, -150, 15), [s.fill, -40]) + form(box(-90, -520, 220, 120, 10), '#fbf7ee', { spray: 0, edge: 5 }) +
      (s.label ? words(20, -444, 50, s.label, 'ink') : many(2, k => flat(box(-62, -490 + k * 36, k ? 100 : 164, 14, 7), ['ink', 40]))),
    shadow: { w: 480 },
  }))

  /** A bookshelf, full. */
  Kit.bookshelf = Kit.part('bookshelf', { fill: 'wood' }, s => {
    const tones = ['accent', 'second', '#e0b04a', ['ink', 18], '#7f9c86', '#d8694f', '#f1e6d2', ['accent', -22]]
    const row = r => {
      let x = -308
      let out = ''
      for (let k = 0; x < 268; k++) {
        const w = 30 + ((k * 7 + r * 5) % 4) * 9
        const h = 150 + ((k * 5 + r * 3) % 5) * 14
        const tip = (k + r) % 7 === 5 ? 7 : 0
        out += `<g transform="rotate(${tip} ${x} ${-40 - r * 252})">${form(box(x, -40 - r * 252 - h, w, h, 4), tones[(k * 3 + r * 2) % tones.length], { spray: 0.4 })}${flat(box(x + 6, -40 - r * 252 - h + 26, w - 12, 9, 3), '#fff6e4', { opacity: 0.55 })}</g>`
        x += w + (tip ? 24 : 3)
      }
      return out
    }
    return { art: form(box(-350, -1050, 700, 1050, 14), [s.fill, -34]) + many(4, row) + many(4, r => form(box(-336, -40 - r * 252, 672, 26, 4), s.fill)) + form(box(-356, -1064, 712, 34, 8), s.fill) + form(box(-356, -1050, 32, 1050, 6), s.fill) + form(box(324, -1050, 32, 1050, 6), [s.fill, -10]), shadow: { w: 760 } }
  })

  /** Width and height of every part at scale 1. */
  Kit.things = {
    person: [260, 905], face: [660, 780], crowd: [900, 380], phone: [430, 880], laptop: [900, 510], clock: [540, 570], calendar: [524, 590], book: [310, 430], bed: [890, 430], pillow: [780, 300], door: [464, 900], window: [720, 690],
    table: [860, 340], counter: [900, 430], chair: [290, 520], sofa: [860, 420], lamp: [260, 860], mug: [330, 260], cup: [290, 480], letter: [600, 400], shoe: [550, 280], car: [900, 440], shop: [700, 1030], stone: [520, 390], heart: [500, 450],
    brain: [600, 500], bulb: [350, 560], key: [420, 200], lock: [400, 700], coin: [300, 300], barbell: [960, 260], dumbbell: [420, 200], plant: [330, 700], tree: [540, 780], tower: [420, 850], balance: [924, 600], gauge: [740, 430], gears: [640, 530],
    jar: [440, 640], battery: [360, 680], hourglass: [390, 570], dominoes: [860, 360], stairs: [860, 600], bars: [760, 700], home: [980, 1230],
    parcel: [612, 432], tub: [300, 274], cash: [602, 198], bin: [552, 624], folder: [490, 660], bookshelf: [712, 1064],
  }
})()

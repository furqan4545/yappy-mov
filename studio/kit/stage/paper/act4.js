const near = T.get("near"), faq = T.get("faq")
near.does(28.0, { mood: "awkward", flush: 0, look: [-0.8, 0.1] })
const no = B.tag("no", "???", { size: 120, x: 540, y: 300, z: 60, look: "dark" }).come(28.42, { from: "pop" })
faq.fade(28.1, 0.55, 5)
faq.go(29.0, { to: "above" }); no.go(29.0, { to: "above" }); near.go(29.0, { to: "below", feel: [0.7, 1] })
// One hour runs through the glass.
const glass = B.thing("glass", { is: "hourglass", level: 1, size: 1180, x: 400, y: 1010, z: 12, float: 2 }).come(29.3, { from: "left", feel: [0.7, 0.9] })
glass.does(29.6, { level: 0.1 }, 2.6)
B.hear(29.8, "sand runs through an hourglass")
const hour = B.tag("hour", "1 hour", { size: 128, x: 760, y: 300, z: 30, look: "blue" }).come(29.9, { from: "right", feel: [0.5, 0.75] })
// Learning it: a wall of books. Then the translating, for real.
const books = B.thing("books", { is: "bookshelf", size: 1180, x: 740, y: 1090, z: 14, float: 0 }).come(30.6, { from: "right", feel: [0.6, 0.85] })
B.hear(31.0, "a heavy bookshelf is pushed into place"); B.jolt(31.02, 6)
hour.go(32.2, { to: "above" }); glass.go(32.25, { to: "left" }); books.go(32.3, { to: "right" })
const tr = B.screen("translate", { states: R("translate-missing").states, w: 1000, h: 1760, x: 540, y: 1050, z: 40, rad: 56 }).come(32.3, { from: "below", feel: [0.65, 0.95] })
tr.view(32.4, { y: 0, zoom: 1 })
tr.turn(33.05, 1)
B.hear(32.9, "fast typing on a phone")
const go = R("translate-missing").states[1].spots.find(s => s.text === "Translate" && s.tag === "button")
B.pointer([{ at: 32.5, x: 900, y: 1500 }, { at: 32.86, x: tr.spot(go, 33.2).x, y: tr.spot(go, 33.2).y, press: 33.3 }, { at: 33.55, x: 940, y: 1500, gone: 33.75 }])
tr.press(33.3, go)
const en = R("translate-missing").states[1].spots.find(s => s.text.startsWith("I purchased"))
tr.view(33.6, { y: 170, x: 0, zoom: 1.12 }, [0.8, 1])
tr.mark(33.85, { ...en, h: 31 }); tr.mark(34.05, { ...en, y: en.y + 31, w: en.w * 0.72, h: 31 })
// Filing it: a black folder lands on everything.
const folder = B.thing("folder", { is: "folder", size: 980, x: 560, y: 920, z: 50, r: -7 }).come(35.02, { from: "big", feel: [0.42, 0.65] })
B.hear(35.24, "a thick office folder falls onto a desk"); B.jolt(35.24, 9)
tr.go(35.5, { to: "small" })
// And the pictures of it.
const inside = { one: Kit.tub({ x: 235, y: 390, scale: 1.05 }), box: Kit.parcel({ x: 235, y: 380, scale: 0.56, logo: L("shop-logo") }), four: [0, 1, 2, 3].map(k => Kit.tub({ x: 140 + (k % 2) * 190, y: 230 + Math.floor(k / 2) * 190, scale: 0.56 })).join("") }
const shots = [[290, 520, -9, "one"], [790, 600, 7, "box"], [500, 1090, -3, "four"]].map(([x, y, r, is], n) => {
  const c = B.card(`shot${n}`, { w: 470, h: 560, x, y, z: 60 + n, r, rad: 12, color: "#fff" }).come(36.36 + n * 0.17, { from: { x: 560, y: 1700 }, feel: [0.5, 0.8] })
  c.layer(0, 99, l => (l.innerHTML = `<div style="position:absolute;left:24px;top:24px;right:24px;bottom:92px;background:${["#ffd9c7", "#cfe0fb", "#ffe9a8"][n]}"></div><svg style="position:absolute;left:0;top:0" width="470" height="468">${inside[is]}</svg>`))
  return c
})
B.hear(36.45, "three photo prints are dealt onto a table")
folder.fade(36.3, 1, 3)
shots.forEach((c, n) => c.go(37.42 + n * 0.05, { to: "above" }))
folder.go(37.45, { to: "left" })

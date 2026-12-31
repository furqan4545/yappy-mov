const sam = B.person("sam5", { ...T.me, pose: "stand", mood: "calm", size: 1560, x: 850, y: 1090, z: 20, flip: true }).come(37.6, { from: "right", feel: [0.7, 0.95] })
// Five hundred dollars, bundle on bundle.
const pile = [...Array(6)].map((_, k) => B.thing(`cash${k}`, { is: "cash", size: 620, x: 350 + (k % 2 ? 22 : -14), y: 1290 - k * 104, r: k % 2 ? 1 : -1, z: 30 + k, float: 0 }).come(38.5 + k * 0.09, { from: { x: 330, y: -500 }, feel: [0.36, 0.7] }))
B.hear(38.7, "bundles of banknotes fall onto each other")
const big = B.price("big", "$500", { size: 640, x: 350, y: 330, z: 60, r: -5, color: "#ffd84d" }).come(39.05, { from: "big", feel: [0.42, 0.6] })
B.jolt(39.2, 8); sam.does(38.9, { pose: "cheer", mood: "laugh" }, 0.3)
// It covers the 60: the small tag comes, and one bundle lies down on it.
const small = B.price("small", "$60", { size: 440, x: 760, y: 1290, z: 62, r: 8, color: "#ff6b5e", ink: "#ffffff" }).come(40.55, { from: "right", feel: [0.5, 0.75] })
pile[5].over(40.95, 70).to(41.0, { x: 730, y: 1270, r: 4 }, [0.45, 0.8])
B.hear(41.2, "a bundle of money is put down"); pile[5].hop(41.0, 0.36, 160)
sam.does(40.2, { pose: "stand", mood: "happy" }); sam.does(41.1, { pose: "chest", mood: "proud" })
// Why would I: he himself, in front of the laptop.
const why = B.clip("why", { file: "assets/broll-36.mp4", w: 1080, h: 1920, x: 540, y: 960, rad: 0, z: 80, float: 0, at: 41.8, until: 47.3, from: 0.2 }).come(41.85, { from: "below", feel: [0.7, 1] })
B.hear(42, "a laptop keyboard, somebody sighs")
;[sam, big, small, ...pile].forEach(th => th.go(42.4, { to: "small" }))
const only = B.price("only", "$60", { size: 560, x: 610, y: 400, z: 90, r: 7, color: "#ff6b5e", ink: "#ffffff" }).come(44.42, { from: "big", feel: [0.42, 0.62] })
B.hear(44.6, "a paper tag slaps down"); only.beat(44.9, 0.08)
only.go(45.35, { to: "right" })

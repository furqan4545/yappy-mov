const me = T.me
// I'll give you an example: the photo goes, he takes out his phone.
T.get("happy").go(6.86, { to: "above", feel: [0.7, 1] })
const sam = B.person("sam2", { ...me, pose: "phone", holds: "phone", size: 1560, x: 205, y: 1090, z: 24 }).come(6.95, { from: "left", feel: [0.8, 0.95] })
// Eight tubs, one after the other, on two shelves above each other.
const shelf = [0, 1].map(k => B.card(`shelf${k}`, { w: 700, h: 28, x: 775, y: 470 + k * 330, z: 14, rad: 14, color: "linear-gradient(#d9a56e,#b98450)", float: 0 }).come(8.0 + k * 0.1, { from: "right", feel: [0.5, 0.95] }))
const at = k => ({ x: 520 + (k % 4) * 162, y: 384 + Math.floor(k / 4) * 330 })
const tubs = [...Array(8)].map((_, k) => B.thing(`tub${k}`, { is: "tub", size: 158, ...at(k), z: 16, float: 0 }).come(8.72 + k * 0.085, { from: { x: at(k).x, y: -100 }, feel: [0.36, 0.66] }))
B.hear(8.8, "eight plastic tubs are set down on a wooden shelf, one after the other")
sam.does(8.7, { mood: "happy" })
// They sent me: the parcel with the real logo.
const one = B.thing("box1", { is: "parcel", logo: L("shop-logo"), size: 620, x: 730, y: 1180, z: 30, float: 0 }).come(10.0, { from: { x: 1500, y: 1060 }, feel: [0.55, 0.8] })
B.hear(10.3, "a heavy cardboard box is put down on the floor"); B.jolt(10.32, 7)
one.does(10.42, { open: 1 }, 0.3)
// Only four: the other four were never there.
;[1, 3, 4, 6].forEach((k, n) => tubs[k].does(10.66 + n * 0.09, { empty: 1 }, 0.01).beat(10.66 + n * 0.09, 0.1))
sam.does(10.7, { mood: "surprised", pose: "think", holds: "" })
const four = B.tag("four", "4 of 8", { size: 74, x: 790, y: 180, z: 34, look: "red" }).come(10.86, { from: "above", feel: [0.45, 0.7] })
B.hear(10.9, "a dull stamp")
// First time I ignored.
sam.does(11.55, { pose: "shrug", mood: "calm" })
four.go(12.1, { to: "right" }); tubs.forEach((t, k) => t.go(12.0 + (k % 4) * 0.04, { to: "right" })); shelf.forEach((s, k) => s.go(12.12 + k * 0.06, { to: "right" })); one.go(12.3, { to: "right" })
// Again eight: a whole tower on the table.
sam.does(12.7, { pose: "phone", holds: "phone" })
const table = B.thing("table", { is: "table", size: 760, x: 730, y: 1690, z: 18, float: 0 }).come(12.75, { from: "below", feel: [0.6, 0.95] })
const spot = k => ({ x: 610 + (k % 2) * 250, y: 1432 - Math.floor(k / 2) * 214 })
const tower = [...Array(8)].map((_, k) => B.thing(`again${k}`, { is: "tub", size: 240, ...spot(k), z: 26 - Math.floor(k / 2), float: 0 }).come(13.3 + k * 0.1, { from: { x: spot(k).x, y: -260 }, feel: [0.4, 0.7] }))
B.hear(13.7, "plastic tubs are stacked on each other")
sam.does(14.3, { mood: "happy", pose: "reach", holds: "" })
B.look(14.5, { x: 590, y: 800, z: 1.07 }, [1.2, 1])
// And again four of them are missing.
;[4, 5, 6, 7].forEach((k, n) => tower[k].go(15.42 + n * 0.07, { to: n % 2 ? "right" : "above", feel: [0.5, 1] }))
B.hear(15.5, "tubs are swept off a table")
sam.does(15.5, { pose: "facepalm", mood: "angry" })
// It costs me $60.
;[0, 1, 2, 3].forEach((k, n) => tower[k].go(16.5 + n * 0.04, { to: "below" })); table.go(16.55, { to: "below" })
sam.go(16.6, { to: "left", feel: [0.7, 1] })
const coins = B.thing("coins", { is: "coin", n: 7, size: 620, x: 540, y: 1330, z: 30, float: 0 }).come(16.7, { from: "below", feel: [0.7, 0.95] })
const sixty = B.price("sixty", "$60", { size: 860, x: 560, y: 600, z: 40, r: -6, color: "#ff6b5e", ink: "#ffffff" }).come(17.12, { from: "big", feel: [0.42, 0.6] })
B.hear(17.3, "a big price tag slaps onto a stack of coins"); B.jolt(17.32, 9)
B.look(16.6, { x: 540, y: 800, z: 1.02 }, [1.4, 1])

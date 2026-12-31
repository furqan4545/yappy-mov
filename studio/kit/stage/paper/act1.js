const me = { skin: "skin3", hair: "curly", top: "#2f6fe0", pants: "#2b3142", sleeves: "hood" }
T.me = me
// A clock as big as the picture, and on "cost" a price tag hangs on it.
const clock = B.thing("clock", { is: "clock", time: 9, fill: "#2b3142", size: 1330, x: 540, y: 850, z: 20 }).come(-0.4, { from: "big", feel: [0.7, 0.8] })
clock.does(0, { time: 11.2 }, 2.6)
B.hear(0.1, "a wall clock ticks")
const tag = B.price("cost", "$?", { size: 760, x: 610, y: 1060, r: -7, z: 30, color: "#ffd84d" }).come(1.12, { from: { x: 900, y: 200 }, feel: [0.5, 0.62] })
B.hear(1.3, "a paper price tag slaps against the clock")
clock.kick(1.28, 0, 16, 1.6); B.jolt(1.28, 6)
tag.beat(1.86, 0.09)
B.look(0, { x: 540, y: 800, z: 1 }); B.look(1.5, { x: 560, y: 850, z: 1.06 }, [1.6, 1])
// Treat your life this way: the clock goes up, the man who lives like that comes.
clock.to(2.5, { x: 790, y: 380, s: 0.42 }, [0.8, 0.9]); tag.to(2.56, { x: 800, y: 660, s: 0.5, r: 5 }, [0.8, 0.9])
B.look(2.5, { x: 540, y: 800, z: 1 }, [1, 1])
const sam = B.person("sam1", { ...me, pose: "walk", mood: "calm", size: 1560, x: 330, y: 1090, z: 25 }).come(2.6, { from: "left", feel: [0.8, 1] })
sam.walks(2.6, 0.7, 2.2); sam.does(3.3, { pose: "reach", mood: "happy" })
// Very happy: his own picture, as big as it gets.
const happy = B.photo("happy", { src: "assets/broll-70.jpg", w: 1080, h: 1920, x: 540, y: 960, rad: 0, edge: 0, z: 40, float: 0, focus: "40% 40%" }).come(4.22, { from: "below", feel: [0.7, 1] })
B.hear(4.5, "a photo slides over the table")
happy.to(4.9, { s: 1.07 }, 1.9)
happy.to(5.62, { w: 830, h: 1170, y: 715, r: -3, rad: 20 }, [0.6, 0.9])
for (const th of [clock, tag, sam]) th.go(4.6, { to: "small" })

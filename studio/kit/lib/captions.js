// The captions: a short phrase on one to three stacked lines, every line scaled to the same width, each word
// going from grey to white as it is said. Drawn from the timeline, so any frame can be asked for in any order.
(function () {
  const WIDTH = 650
  const CAP = 0.7

  function build(root, data) {
    const gap = (w, i) => (i && w.g !== 0 ? ' ' : '')
    const whole = line => line.map((w, i) => gap(w, i) + w.s).join('')
    // Hindi and its relatives carry marks above and below the letters.
    const GAP = data.tall ? 46 : 24
    const probe = document.createElement('span')
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${data.weight} 100px ${data.font};letter-spacing:0`
    root.appendChild(probe)
    const widthAt100 = text => {
      probe.textContent = text
      return probe.getBoundingClientRect().width || 1
    }
    const tl = gsap.timeline({ paused: true })
    data.chunks.forEach((c, k) => {
      const box = document.createElement('div')
      box.id = `cap${k}`
      box.style.cssText = 'position:absolute;left:0;top:0;width:1080px;height:1920px;visibility:hidden'
      const sizes = c.lines.map(l => {
        const wide = widthAt100(whole(l))
        // Never smaller than can be read, but a very long word still has to fit on the screen.
        return Math.min(Math.max(34, Math.min(92, (WIDTH / wide) * 100)), (980 / wide) * 100)
      })
      const height = sizes.reduce((t, s) => t + s * CAP, 0) + GAP * (sizes.length - 1)
      let y = data.y - height / 2
      c.lines.forEach((line, n) => {
        const size = sizes[n]
        const el = document.createElement('div')
        const textWidth = (widthAt100(whole(line)) * size) / 100
        const left = 540 - textWidth / 2
        el.style.cssText = `position:absolute;left:${left}px;top:${y - size * (data.ascent - CAP)}px;font:${data.weight} ${size}px/1 ${data.font};white-space:pre;direction:${data.rtl ? 'rtl' : 'ltr'};color:${data.dark ? '#14161c' : '#fff'};text-shadow:${data.dark ? '0 0 14px rgba(255,255,255,.9),0 0 4px rgba(255,255,255,.8)' : '0 3px 7px rgba(0,0,0,.6),0 0 3px rgba(0,0,0,.5),0 0 26px rgba(0,0,0,.4)'}`
        line.forEach((w, i) => {
          const span = document.createElement('span')
          span.textContent = gap(w, i) + w.s
          span.style.opacity = '0'
          el.appendChild(span)
          tl.fromTo(span, { opacity: 0.36 }, { opacity: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, Math.max(0, w.t - 0.04))
        })
        box.appendChild(el)
        y += size * CAP + GAP
      })
      root.appendChild(box)
      tl.set(box, { visibility: 'visible' }, Math.max(0, c.from))
      tl.set(box, { visibility: 'hidden' }, c.to)
    })
    probe.remove()
    return tl
  }
  window.YapCaptions = { build }
})()

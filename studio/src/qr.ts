/**
 * QR code rendering for the pairing code: an SVG for the status page and
 * coloured half-block text for the terminal. Uses qrcode-generator (MIT, no dependencies).
 */
import qrcode from 'qrcode-generator'

type Ecl = 'L' | 'M' | 'Q' | 'H'

function make(text: string, ecl: Ecl) {
  const qr = qrcode(0, ecl)
  qr.addData(text, 'Byte')
  qr.make()
  return qr
}

/** A crisp black-on-white SVG. Scales to any size (viewBox), with a quiet zone of `margin` modules. */
export function qrSvg(text: string, opts: { margin?: number; ecl?: Ecl; label?: string } = {}): string {
  const margin = opts.margin ?? 4
  const qr = make(text, opts.ecl ?? 'M')
  const n = qr.getModuleCount()
  const size = n + margin * 2
  let d = ''
  for (let y = 0; y < n; y++) {
    let x = 0
    while (x < n) {
      if (!qr.isDark(y, x)) {
        x++
        continue
      }
      // Merge runs of dark modules into one rectangle per row.
      let run = 1
      while (x + run < n && qr.isDark(y, x + run)) run++
      d += `M${x + margin} ${y + margin}h${run}v1h-${run}z`
      x += run
    }
  }
  const label = (opts.label ?? 'Pairing QR code').replace(/[<>&"]/g, '')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${label}">` +
    `<rect width="${size}" height="${size}" fill="#fff"/>` +
    `<path fill="#000" d="${d}"/>` +
    `</svg>`
  )
}

/**
 * Terminal QR code. Two modules per character row using "▀" with explicit
 * 256-colour black (16) and white (231), so it scans on light and dark terminal themes.
 * With color=false it draws dark modules as blocks (right on light themes; most phones also read the inverse).
 */
export function qrTerminal(text: string, opts: { color?: boolean; margin?: number; ecl?: Ecl } = {}): string {
  const color = opts.color ?? true
  const margin = opts.margin ?? 2
  const qr = make(text, opts.ecl ?? 'L')
  const n = qr.getModuleCount()
  const size = n + margin * 2
  const dark = (x: number, y: number) => {
    const qx = x - margin
    const qy = y - margin
    return qx >= 0 && qy >= 0 && qx < n && qy < n && qr.isDark(qy, qx)
  }

  const lines: string[] = []
  for (let y = 0; y < size; y += 2) {
    let line = ''
    if (color) {
      let lastFg = -1
      let lastBg = -1
      for (let x = 0; x < size; x++) {
        const fg = dark(x, y) ? 16 : 231
        const bg = y + 1 < size && dark(x, y + 1) ? 16 : 231
        if (fg !== lastFg) line += `\x1b[38;5;${fg}m`
        if (bg !== lastBg) line += `\x1b[48;5;${bg}m`
        lastFg = fg
        lastBg = bg
        line += '▀'
      }
      line += '\x1b[0m'
    } else {
      for (let x = 0; x < size; x++) {
        const top = dark(x, y)
        const bottom = y + 1 < size && dark(x, y + 1)
        line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' '
      }
    }
    lines.push(line)
  }
  return lines.join('\n')
}

import AppKit
// The square drawing, cut to the shape of a Mac icon: 824 of 1024 points, with its soft shadow.
let a = CommandLine.arguments, art = NSImage(contentsOfFile: a[1])!
let b = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
let g = NSGraphicsContext(bitmapImageRep: b)!
NSGraphicsContext.current = g
let r = NSRect(x: 100, y: 100, width: 824, height: 824), shape = NSBezierPath(roundedRect: r, xRadius: 185, yRadius: 185)
g.saveGraphicsState()
let s = NSShadow(); s.shadowColor = NSColor.black.withAlphaComponent(0.3); s.shadowBlurRadius = 20; s.shadowOffset = NSSize(width: 0, height: -10); s.set()
NSColor(red: 1, green: 0.85, blue: 0.23, alpha: 1).setFill(); shape.fill()
g.restoreGraphicsState()
shape.addClip()
art.draw(in: r)
try! b.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[2]))

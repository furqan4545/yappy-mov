// Cuts what a picture is about out of its background, with the subject lifting that is part of macOS 14 and newer. Nothing leaves the Mac.
//   cut-out photo.jpg out.png [longest side]           the thing or person in front, everything else clear
//   cut-out clip.mp4 folder [longest side] [from] [seconds] [pictures a second]     a person who moves: 001.png, 002.png ...
// Prints one line of JSON: how big it is, and how much of the picture it was. Exit code 2: there is nothing to cut out.
import AVFoundation
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

let a = CommandLine.arguments
guard a.count > 2 else { print("cut-out <picture or clip> <out>"); exit(1) }
let from = URL(fileURLWithPath: a[1]), to = URL(fileURLWithPath: a[2]), side = CGFloat(a.count > 3 ? Double(a[3]) ?? 1400 : 1400)
let context = CIContext(options: [.useSoftwareRenderer: false])
func fail(_ why: String, _ code: Int32 = 1) -> Never { FileHandle.standardError.write(Data((why + "\n").utf8)); exit(code) }

func smaller(_ i: CIImage) -> CIImage {
    let k = min(1, side / max(i.extent.width, i.extent.height))
    return k < 1 ? i.transformed(by: .init(scaleX: k, y: k)) : i
}
func write(_ i: CIImage, _ url: URL) {
    let whole = i.extent.integral
    guard let c = context.createCGImage(i, from: whole, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!), let d = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { fail("it can't be written") }
    CGImageDestinationAddImage(d, c, nil)
    CGImageDestinationFinalize(d)
}
/// The picture where the mask is white, and nothing elsewhere. The edge comes in by a hair, so no rim of the old background stays.
func lift(_ picture: CIImage, _ mask: CIImage) -> CIImage {
    let m = mask.transformed(by: .init(scaleX: picture.extent.width / mask.extent.width, y: picture.extent.height / mask.extent.height))
        .applyingFilter("CIMorphologyMinimum", parameters: ["inputRadius": 1.2]).applyingFilter("CIGaussianBlur", parameters: ["inputRadius": 0.8]).cropped(to: picture.extent)
    return picture.applyingFilter("CIBlendWithMask", parameters: ["inputBackgroundImage": CIImage(color: .clear).cropped(to: picture.extent), "inputMaskImage": m])
}
/// Where in a mask something is.
func bounds(_ mask: CVPixelBuffer) -> CGRect? {
    CVPixelBufferLockBaseAddress(mask, .readOnly); defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    let w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask), row = CVPixelBufferGetBytesPerRow(mask), base = CVPixelBufferGetBaseAddress(mask)!
    let float = CVPixelBufferGetPixelFormatType(mask) == kCVPixelFormatType_OneComponent32Float
    var x0 = w, x1 = -1, y0 = h, y1 = -1
    for y in stride(from: 0, to: h, by: 2) { for x in stride(from: 0, to: w, by: 2) {
        let on = float ? base.advanced(by: y * row + x * 4).assumingMemoryBound(to: Float.self).pointee > 0.5 : base.advanced(by: y * row + x).assumingMemoryBound(to: UInt8.self).pointee > 127
        if on { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) }
    } }
    return x1 < 0 ? nil : CGRect(x: CGFloat(x0) / CGFloat(w), y: CGFloat(y0) / CGFloat(h), width: CGFloat(x1 - x0 + 1) / CGFloat(w), height: CGFloat(y1 - y0 + 1) / CGFloat(h))
}
func crop(_ i: CIImage, _ r: CGRect) -> CIImage {
    let e = i.extent, box = CGRect(x: r.minX * e.width, y: (1 - r.maxY) * e.height, width: r.width * e.width, height: r.height * e.height).insetBy(dx: -4, dy: -4).integral.intersection(e)
    return i.cropped(to: box).transformed(by: .init(translationX: -box.minX, y: -box.minY))
}

let still = CGImageSourceCreateWithURL(from as CFURL, nil).flatMap { CGImageSourceGetType($0) } != nil
if still {
    guard #available(macOS 14.0, *) else { fail("macOS 14 or newer is needed") }
    guard let raw = CIImage(contentsOf: from, options: [.applyOrientationProperty: true]) else { fail("it can't be read") }
    let picture = smaller(raw).transformed(by: .init(translationX: -smaller(raw).extent.minX, y: -smaller(raw).extent.minY))
    let ask = VNGenerateForegroundInstanceMaskRequest(), door = VNImageRequestHandler(ciImage: picture)
    try? door.perform([ask])
    guard let seen = ask.results?.first, !seen.allInstances.isEmpty else { fail("nothing stands out", 2) }
    guard let mask = try? seen.generateScaledMaskForImage(forInstances: seen.allInstances, from: door), let box = bounds(mask) else { fail("nothing stands out", 2) }
    let out = crop(lift(picture, CIImage(cvPixelBuffer: mask)), box)
    write(out, to)
    print("{\"w\":\(Int(out.extent.width)),\"h\":\(Int(out.extent.height)),\"things\":\(seen.allInstances.count),\"share\":\(String(format: "%.3f", box.width * box.height)),\"touches\":{\"left\":\(box.minX < 0.01),\"right\":\(box.maxX > 0.99),\"top\":\(box.minY < 0.01),\"bottom\":\(box.maxY > 0.99)}}")
} else {
    let begin = a.count > 4 ? Double(a[4]) ?? 0 : 0, long = a.count > 5 ? Double(a[5]) ?? 3 : 3, fps = a.count > 6 ? Double(a[6]) ?? 15 : 15
    let asset = AVURLAsset(url: from), g = AVAssetImageGenerator(asset: asset)
    g.appliesPreferredTrackTransform = true
    g.requestedTimeToleranceBefore = .zero
    g.requestedTimeToleranceAfter = .zero
    g.maximumSize = CGSize(width: side, height: side)
    try? FileManager.default.createDirectory(at: to, withIntermediateDirectories: true)
    let ask = VNGeneratePersonSegmentationRequest()
    ask.qualityLevel = .accurate
    ask.outputPixelFormat = kCVPixelFormatType_OneComponent8
    var frames: [(CIImage, CIImage)] = [], all = CGRect.null
    let end = min(CMTimeGetSeconds(asset.duration) - 0.05, begin + long)
    var t = begin
    while t < end {
        autoreleasepool {
            guard let c = try? g.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
            let i = CIImage(cgImage: c)
            try? VNImageRequestHandler(ciImage: i).perform([ask])
            guard let m = ask.results?.first?.pixelBuffer, let b = bounds(m) else { return }
            all = all.union(b)
            // The request uses its buffer again for the next picture.
            let mask = CIImage(cvPixelBuffer: m)
            guard let kept = context.createCGImage(mask, from: mask.extent) else { return }
            frames.append((i, CIImage(cgImage: kept)))
        }
        t += 1 / fps
    }
    guard frames.count > 2, !all.isNull else { fail("nobody is in it", 2) }
    var size = CGSize.zero
    for (k, f) in frames.enumerated() { autoreleasepool { let out = crop(lift(f.0, f.1), all); size = out.extent.size; write(out, to.appendingPathComponent(String(format: "%03d.png", k + 1))) } }
    print("{\"w\":\(Int(size.width)),\"h\":\(Int(size.height)),\"n\":\(frames.count),\"fps\":\(fps),\"share\":\(String(format: "%.3f", all.width * all.height)),\"touches\":{\"left\":\(all.minX < 0.01),\"right\":\(all.maxX > 0.99),\"top\":\(all.minY < 0.01),\"bottom\":\(all.maxY > 0.99)}}")
}

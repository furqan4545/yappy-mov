// Says how likely it is that a picture shows nudity or something sexual, before a photo goes into a video and after a video is made.
//   see-nudity Nudity.mlmodelc picture.jpg …      one line for each picture, in order: 0.0312 (0: surely not, 1: surely), or "-" when it can't be read
// It runs on this Mac alone and sends nothing anywhere. The model is huggingface.co/Marqo/nsfw-image-detection-384 (Apache-2.0), see studio/kit/guard/README.md.
import CoreML
import Foundation
import ImageIO
import Vision

let given = CommandLine.arguments
guard given.count > 2 else {
  FileHandle.standardError.write(Data("see-nudity <model> <picture> …\n".utf8))
  exit(64)
}

let seen: VNCoreMLModel
do {
  seen = try VNCoreMLModel(for: MLModel(contentsOf: URL(fileURLWithPath: given[1])))
} catch {
  FileHandle.standardError.write(Data("The model can't be opened: \(error.localizedDescription)\n".utf8))
  exit(1)
}

func look(_ image: CGImage) throws -> Double {
  let ask = VNCoreMLRequest(model: seen)
  ask.imageCropAndScaleOption = .scaleFill
  try VNImageRequestHandler(cgImage: image).perform([ask])
  guard let found = (ask.results as? [VNCoreMLFeatureValueObservation])?.first?.featureValue.multiArrayValue, found.count > 0 else { throw CocoaError(.featureUnsupported) }
  return found[0].doubleValue
}

/// The model looks at squares. A tall or wide picture is shown as a whole, and also in three squares, so that nothing in it gets too small to see.
func parts(_ image: CGImage) -> [CGImage] {
  let (w, h) = (image.width, image.height)
  let side = min(w, h)
  let room = max(w, h) - side
  guard Double(max(w, h)) / Double(max(1, side)) > 1.25 else { return [image] }
  return [image] + [0, room / 2, room].compactMap { at in image.cropping(to: w > h ? CGRect(x: at, y: 0, width: side, height: side) : CGRect(x: 0, y: at, width: side, height: side)) }
}

for path in given.dropFirst(2) {
  autoreleasepool {
    let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1024] as CFDictionary
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options), let most = try? parts(image).map(look).max() else { return print("-") }
    print(String(format: "%.4f", most))
  }
}

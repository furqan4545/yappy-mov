// The recording itself: whatever the microphone hands over goes into one small .m4a, and comes back with its loudness.
import AVFoundation

final class VoiceFile {
  /// The same file as the app's other recordings: see VOICE in src/hooks/useRecorder.ts.
  static let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 44_100, channels: 1, interleaved: false)!
  private static let settings: [String: Any] = [
    AVFormatIDKey: kAudioFormatMPEG4AAC,
    AVSampleRateKey: format.sampleRate,
    AVNumberOfChannelsKey: 1,
    AVEncoderBitRateKey: 96_000
  ]
  /// The mouth moves about thirty times a second.
  private static let step = Int(format.sampleRate / 30)
  private static let bars = 56

  let url: URL
  private var file: AVAudioFile?
  private var converter: AVAudioConverter?
  private var frames: AVAudioFramePosition = 0
  private var loud: [Double] = []

  var seconds: Double { Double(frames) / Self.format.sampleRate }

  init(url: URL) throws {
    self.url = url
    file = try AVAudioFile(forWriting: url, settings: Self.settings, commonFormat: .pcmFormatFloat32, interleaved: false)
  }

  /// Writes one piece. Gives it back the way it was written, with how loud it is, step by step. Nothing when there is nothing in it.
  func add(_ buffer: AVAudioPCMBuffer) throws -> (piece: AVAudioPCMBuffer, levels: [Double])? {
    guard let file, buffer.frameLength > 0, let piece = convert(buffer), piece.frameLength > 0 else { return nil }
    try file.write(from: piece)
    frames += AVAudioFramePosition(piece.frameLength)
    let levels = Self.levels(of: piece)
    loud += levels
    return (piece, levels)
  }

  /// Only now can the file be played. After this nothing more goes in.
  func close() {
    if #available(iOS 18.0, macOS 15.0, *) { file?.close() }
    // Older systems write the end of the file when nobody holds it any more.
    file = nil
    converter = nil
  }

  /// Other headphones, another rate: a new converter, and the file never notices.
  private func convert(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    if buffer.format == Self.format { return buffer }
    if converter?.inputFormat != buffer.format { converter = AVAudioConverter(from: buffer.format, to: Self.format) }
    let room = AVAudioFrameCount(Double(buffer.frameLength) * Self.format.sampleRate / buffer.format.sampleRate) + 256
    guard let converter, let out = AVAudioPCMBuffer(pcmFormat: Self.format, frameCapacity: room) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if given {
        status.pointee = .noDataNow
        return nil
      }
      given = true
      status.pointee = .haveData
      return buffer
    }
    return error == nil ? out : nil
  }

  private static func levels(of piece: AVAudioPCMBuffer) -> [Double] {
    guard let samples = piece.floatChannelData?[0] else { return [] }
    let count = Int(piece.frameLength)
    let parts = max(1, Int((Double(count) / Double(step)).rounded()))
    return (0..<parts).map { part in
      let from = part * count / parts
      let to = max(from + 1, (part + 1) * count / parts)
      var sum = 0.0
      for k in from..<min(to, count) { sum += Double(samples[k]) * Double(samples[k]) }
      return loudness(10 * log10(max(1e-16, sum / Double(to - from))))
    }
  }

  /// 0 to 1, as loudness() in src/hooks/useRecorder.ts reckons it.
  private static func loudness(_ db: Double) -> Double {
    pow(min(1, max(0, (db + 50) / 50)), 1.3)
  }

  /// The little picture of the voice, as toBars() in src/hooks/useRecorder.ts draws it.
  func picture() -> [Double] {
    guard !loud.isEmpty else { return Array(repeating: 0.1, count: Self.bars) }
    let out = (0..<Self.bars).map { k -> Double in
      let from = k * loud.count / Self.bars
      let part = loud[from..<max(from + 1, (k + 1) * loud.count / Self.bars)]
      return part.reduce(0, +) / Double(part.count)
    }
    let top = max(0.05, out.max() ?? 0)
    return out.map { (max(0.08, $0 / top) * 100).rounded() / 100 }
  }
}

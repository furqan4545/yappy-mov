// Takes the room, the fan and the street out of a recording and leaves the person who talks, with the voice isolation that is
// part of macOS. The voice itself stays theirs: nothing is spoken again, and nothing moves in time.
//   clean-voice <in.wav> <out.wav> [how much, 0 to 100]
import AVFoundation
import AudioToolbox

func fail(_ why: String) -> Never {
  FileHandle.standardError.write(Data((why + "\n").utf8))
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 3 else { fail("clean-voice <in.wav> <out.wav> [0-100]") }
let amount = args.count > 3 ? min(100, max(0, Float(args[3]) ?? 100)) : 100

do {
  let source = try AVAudioFile(forReading: URL(fileURLWithPath: args[1]))
  let format = source.processingFormat
  let isolation = AVAudioUnitEffect(audioComponentDescription: AudioComponentDescription(
    componentType: kAudioUnitType_Effect, componentSubType: kAudioUnitSubType_AUSoundIsolation,
    componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0))
  let engine = AVAudioEngine()
  let player = AVAudioPlayerNode()
  engine.attach(player)
  engine.attach(isolation)
  engine.connect(player, to: isolation, format: format)
  engine.connect(isolation, to: engine.mainMixerNode, format: format)
  let block: AVAudioFrameCount = 4096
  try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: block)

  let unit = isolation.audioUnit
  // The better of the two voice models is there from macOS 15 on.
  var kind = Float(kAUSoundIsolationSoundType_Voice)
  if #available(macOS 15.0, *) { kind = Float(kAUSoundIsolationSoundType_HighQualityVoice) }
  AudioUnitSetParameter(unit, AudioUnitParameterID(kAUSoundIsolationParam_SoundToIsolate), kAudioUnitScope_Global, 0, kind, 0)
  guard AudioUnitSetParameter(unit, AudioUnitParameterID(kAUSoundIsolationParam_WetDryMixPercent), kAudioUnitScope_Global, 0, amount, 0) == noErr else { fail("The voice isolation can't be set.") }

  try engine.start()
  player.scheduleFile(source, at: nil)
  player.play()

  // It answers a little late. That much is asked for on top and thrown away at the start, so every word stays where it was.
  let late = AVAudioFramePosition((isolation.auAudioUnit.latency * format.sampleRate).rounded())
  let wanted = source.length
  let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: format.sampleRate, AVNumberOfChannelsKey: format.channelCount, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false]
  let out = try AVAudioFile(forWriting: URL(fileURLWithPath: args[2]), settings: settings, commonFormat: format.commonFormat, interleaved: format.isInterleaved)
  let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: block)!
  var skip = late
  var written: AVAudioFramePosition = 0
  while written < wanted {
    let status = try engine.renderOffline(block, to: buffer)
    guard status == .success else { fail("The voice isolation stopped (\(status.rawValue)).") }
    var n = AVAudioFramePosition(buffer.frameLength)
    if skip > 0 {
      let gone = min(skip, n)
      skip -= gone
      n -= gone
      guard n > 0 else { continue }
      for c in 0..<Int(format.channelCount) { memmove(buffer.floatChannelData![c], buffer.floatChannelData![c] + Int(gone), Int(n) * MemoryLayout<Float>.size) }
    }
    buffer.frameLength = AVAudioFrameCount(min(n, wanted - written))
    try out.write(from: buffer)
    written += AVAudioFramePosition(buffer.frameLength)
  }
  print("late \(late)")
} catch {
  fail(error.localizedDescription)
}

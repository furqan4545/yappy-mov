// One reading, from the first word to the last: the sound goes into the file, and the app hears how loud it is.
import AVFoundation

/// Everything here happens on `queue`, one thing after the other. Only `take` comes from the microphone's own thread, and what
/// the two share is behind `lock`.
final class Reading {
  struct Kept {
    let uri: String
    let seconds: Double
    let levels: [Double]
  }

  private let queue: DispatchQueue
  private let maxSeconds: Double
  private let send: (String, [String: Any]) -> Void

  private let lock = NSLock()
  private let voice: VoiceFile
  /// Nothing is kept while this is on: the phone itself is speaking.
  private var held: Bool

  private var engine = AVAudioEngine()
  /// The engine listens. Without a microphone even asking for its input can end the app, so it is only what was set up is taken back.
  private var tapped = false
  private var watching: [NSObjectProtocol] = []
  private(set) var over = false
  private(set) var kept: Kept?

  init(options: ReadAlongOptions, queue: DispatchQueue, send: @escaping (String, [String: Any]) -> Void) throws {
    self.queue = queue
    self.send = send
    maxSeconds = options.maxSeconds
    held = options.held
    // Next to the app's other recordings, so that one whose app was closed in time is found again at the next start.
    let folder = try FileManager.default
      .url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("ExpoAudio", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    voice = try VoiceFile(url: folder.appendingPathComponent("recording-\(UUID().uuidString).m4a"))
  }

  func begin(buzz: Bool) throws {
    // From the start: headphones can change the microphone in the very moment it is turned on.
    watch()
    do {
      try takeSession(buzz: buzz)
      do {
        try run()
      } catch {
        // Whatever had the microphone before may need a moment to let go of it.
        stopEngine()
        Thread.sleep(forTimeInterval: 0.25)
        engine = AVAudioEngine()
        try run()
      }
    } catch {
      over = true
      unwatch()
      quiet()
      voice.close()
      try? FileManager.default.removeItem(at: voice.url)
      giveSessionBack()
      throw error
    }
  }

  /// Ends it and closes the file. With a reason when nobody asked for it: then the app is told.
  @discardableResult
  func end(_ reason: String? = nil) -> Kept? {
    if over { return kept }
    over = true
    unwatch()
    quiet()
    lock.lock()
    let seconds = voice.seconds
    let levels = voice.picture()
    voice.close()
    lock.unlock()
    giveSessionBack()
    if seconds > 0 { kept = Kept(uri: voice.url.absoluteString, seconds: seconds, levels: levels) }
    else { try? FileManager.default.removeItem(at: voice.url) }
    if let reason { send("ended", ["reason": reason]) }
    return kept
  }

  func hold(_ on: Bool) {
    lock.lock()
    held = on
    lock.unlock()
  }

  // MARK: The sound

  /// The same session as expo-audio's recorder: other sound stops, and headphones may be the microphone.
  private func takeSession(buzz: Bool) throws {
    let session = AVAudioSession.sharedInstance()
    var options: AVAudioSession.CategoryOptions = [.defaultToSpeaker]
#if compiler(>=6.2) // Xcode 26
    options.insert(.allowBluetoothHFP)
#else
    options.insert(.allowBluetooth)
#endif
    try session.setCategory(.playAndRecord, mode: .default, options: options)
    // Otherwise the phone can't buzz while it listens. Only for somebody who needs the buzz: it can be heard in the recording.
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(buzz)
    try session.setActive(true)
  }

  /// In this order, or the film afterwards comes out of the earpiece, and somebody's music stays silent.
  private func giveSessionBack() {
    let session = AVAudioSession.sharedInstance()
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
    try? session.setAllowHapticsAndSystemSoundsDuringRecording(false)
    try? session.setCategory(.playback, mode: .default, options: [])
  }

  private func run() throws {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    // During a phone call there is a microphone without a rate, and listening to that would end the app.
    guard format.sampleRate > 0, format.channelCount > 0 else { throw NoMicrophoneException() }
    // No format of our own: what comes always fits, and VoiceFile makes the rest of it.
    input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 15), format: nil) { [weak self] buffer, _ in
      self?.take(buffer)
    }
    tapped = true
    engine.prepare()
    try engine.start()
  }

  /// Comes from the microphone's own thread.
  private func take(_ buffer: AVAudioPCMBuffer) {
    lock.lock()
    if held {
      lock.unlock()
      return
    }
    do {
      let added = try voice.add(buffer)
      let seconds = voice.seconds
      lock.unlock()
      if let levels = added?.levels, let last = levels.last {
        send("level", ["value": last, "seconds": seconds, "values": levels])
      }
      if seconds >= maxSeconds { queue.async { self.end("full") } }
    } catch {
      lock.unlock()
      // The phone has no room left, most likely. What is in the file stays.
      queue.async { self.end("broken") }
    }
  }

  /// Ears off. Never while holding the lock: the last piece may still be on its way through `take`.
  private func quiet() {
    stopEngine()
  }

  private func stopEngine() {
    if tapped { engine.inputNode.removeTap(onBus: 0) }
    tapped = false
    engine.stop()
  }

  private func watch() {
    // A call, an alarm, Siri. The story takes 16 seconds, so it ends here with all that was said and can be read again.
    on(AVAudioSession.interruptionNotification) { me, note in
      let kind = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
      if kind == .began { me.end("interrupted") }
    }
    on(AVAudioSession.mediaServicesWereResetNotification) { me, _ in me.end("interrupted") }
    // Headphones came or went, and with them another microphone: the engine has stopped by itself and starts again with that one.
    on(.AVAudioEngineConfigurationChange) { me, note in
      if note.object as AnyObject? === me.engine { me.runAgain(tries: 3) }
    }
  }

  private func on(_ name: Notification.Name, _ work: @escaping (Reading, Notification) -> Void) {
    watching.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] note in
      // Never right here: the engine must not go away while it is telling us something.
      self?.queue.async {
        guard let self, !self.over else { return }
        work(self, note)
      }
    })
  }

  private func unwatch() {
    watching.forEach(NotificationCenter.default.removeObserver)
    watching = []
  }

  private func runAgain(tries: Int) {
    guard !over else { return }
    stopEngine()
    engine = AVAudioEngine()
    do {
      try run()
    } catch {
      stopEngine()
      // The new microphone may need a moment.
      if tries > 0 { queue.asyncAfter(deadline: .now() + 0.25) { self.runAgain(tries: tries - 1) } }
      else { end("interrupted") }
    }
  }
}

// Records the story while it is read out loud, and says how loud it is. See docs/first-video.md.
// There is no speech recognition in here, not even switched off: the App Store refuses an app that has it without a sentence that says why.
import AVFoundation
import ExpoModulesCore

struct ReadAlongOptions: Record {
  @Field var maxSeconds: Double = 120
  /// Starts without keeping anything, until hold(false). For a screen reader that still has to speak.
  @Field var held: Bool = false
  /// The phone may buzz while it listens.
  @Field var buzz: Bool = false
}

struct ReadAlongRecording: Record {
  @Field var uri: String = ""
  @Field var seconds: Double = 0
  @Field var levels: [Double] = []
}

final class NoMicrophoneException: Exception, @unchecked Sendable {
  override var reason: String {
    "There is no microphone to listen to right now"
  }
}

public final class ReadAlongModule: Module {
  private let queue = DispatchQueue(label: "com.yapperboard.read-along", qos: .userInitiated)
  /// Only touched on `queue`. The last one stays, so that a recording that ended by itself can still be asked for.
  private var reading: Reading?

  public func definition() -> ModuleDefinition {
    Name("ReadAlong")

    Events("level", "ended")

    // Asks for the microphone.
    AsyncFunction("ask") { (promise: Promise) in
      Self.askForMicrophone { promise.resolve(["microphone": $0]) }
    }

    AsyncFunction("start") { (options: ReadAlongOptions) in
      self.reading?.end()
      self.reading = nil
      let next = try Reading(options: options, queue: self.queue, send: self.teller())
      try next.begin(buzz: options.buzz)
      self.reading = next
    }.runOnQueue(queue)

    // While this is on nothing is kept and nothing is listened to.
    AsyncFunction("hold") { (on: Bool) in
      self.reading?.hold(on)
    }.runOnQueue(queue)

    // Ends it and hands the recording over. Also one that ended by itself, as often as somebody asks.
    AsyncFunction("stop") { () -> ReadAlongRecording? in
      guard let kept = self.reading?.end() else { return nil }
      let recording = ReadAlongRecording()
      recording.uri = kept.uri
      recording.seconds = kept.seconds
      recording.levels = kept.levels
      return recording
    }.runOnQueue(queue)

    // Nobody reads a story from another app. The file is closed at once, before iOS can put this one to sleep.
    OnAppEntersBackground {
      self.queue.async { self.reading?.end("left") }
    }

    OnDestroy {
      let last = self.reading
      self.queue.async { last?.end() }
    }
  }

  private func teller() -> (String, [String: Any]) -> Void {
    { [weak self] event, body in self?.sendEvent(event, body) }
  }

  /// Without its sentence in Info.plist, asking ends the app.
  private static func explains(_ key: String) -> Bool {
    Bundle.main.object(forInfoDictionaryKey: key) != nil
  }

  private static func askForMicrophone(_ done: @escaping @Sendable (Bool) -> Void) {
    guard explains("NSMicrophoneUsageDescription") else { return done(false) }
    if #available(iOS 17.0, *) {
      AVAudioApplication.requestRecordPermission(completionHandler: done)
    } else {
      AVAudioSession.sharedInstance().requestRecordPermission(done)
    }
  }
}

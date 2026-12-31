import UIKit
import UserNotifications

/// The net under everything: a call to the studio for each video, `GET /v1/videos/<id>/wait`, which is answered when the video is over. iOS itself keeps it
/// open while the app sleeps, and wakes the app when it ends, or starts it again when it had been ended meanwhile.
///
/// Why this isn't one of expo-file-system's downloads: when iOS had to end the app, which it often does within ten minutes, it starts it again in the
/// background without a screen. JavaScript doesn't run then, and that package only hears about downloads that JavaScript has started in the same run.
/// So nobody would be told. Here the notification is sent without JavaScript in that case.
///
/// Each call has a URLSession of its own. iOS only wakes the app when everything in a session is over, so in one for all of them the video that is done
/// would have to wait for the next one, and the address that has answered for the one that is dead.
final class Waiting: NSObject, URLSessionDownloadDelegate {
  static let shared = Waiting()
  /// What the name of each of these sessions starts with. Then comes the video, and a number of its own.
  static let prefix = "\(Bundle.main.bundleIdentifier ?? "app").keep-going.wait."
  /// The names of the open ones are kept, because only by its name one is found again after the app was started again.
  private static let key = "keepGoingCalls"

  /// There while JavaScript runs and listens. It then does everything itself.
  weak var module: KeepGoingModule?

  /// Travels with the call, so that it is still there when the app has been started again.
  struct Call: Codable {
    /// What the studio calls the video.
    let job: String
    /// What the phone calls it. Opens the right one when the notification is tapped.
    let id: String
    let title: String
    let body: String
    let failedTitle: String
    let failedBody: String
  }

  // Everything here happens on the main thread.
  private var sessions: [String: URLSession] = [:]
  private var answers: [String: String] = [:]
  private var asleepAgain: [String: () -> Void] = [:]
  private var found = false

  /// The same call to each of `urls`, which are different ways to the same studio. The first answer counts. Takes the place of what was open for this video.
  func start(_ call: Call, _ urls: [URL], _ headers: [String: String]) {
    DispatchQueue.main.async { [self] in
      findAgain()
      drop(call.job)
      for url in urls {
        let name = "\(Self.prefix)\(call.job).\(UUID().uuidString)"
        let session = open(name)
        writeDown()
        var request = URLRequest(url: url)
        for (field, value) in headers { request.setValue(value, forHTTPHeaderField: field) }
        let task = session.downloadTask(with: request)
        task.taskDescription = (try? JSONEncoder().encode(call)).map { String(decoding: $0, as: UTF8.self) }
        task.resume()
      }
    }
  }

  func stop(_ job: String) {
    DispatchQueue.main.async { [self] in
      findAgain()
      drop(job)
      writeDown()
    }
  }

  /// iOS has woken or started the app because this one has ended. `done` may only be called once that has been heard.
  func woken(_ name: String, _ done: @escaping () -> Void) {
    findAgain()
    // Heard already, or stopped.
    guard sessions[name] != nil else { return done() }
    asleepAgain.removeValue(forKey: name)?()
    asleepAgain[name] = done
  }

  /// Those from before the app was started again.
  private func findAgain() {
    guard !found else { return }
    found = true
    for name in UserDefaults.standard.stringArray(forKey: Self.key) ?? [] { _ = open(name) }
  }

  private func writeDown() { UserDefaults.standard.set(Array(sessions.keys), forKey: Self.key) }

  private func open(_ name: String) -> URLSession {
    let config = URLSessionConfiguration.background(withIdentifier: name)
    config.sessionSendsLaunchEvents = true
    config.isDiscretionary = false
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.urlCache = nil
    // The studio says something every 15 seconds, and ends the call itself after 25 minutes. An address that is dead is given up a little after that.
    config.timeoutIntervalForRequest = 60
    config.timeoutIntervalForResource = 27 * 60
    let session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
    sessions[name] = session
    return session
  }

  /// Ends whatever is open for a video. What still comes from it isn't listened to.
  private func drop(_ job: String) {
    for (name, session) in sessions where name.hasPrefix("\(Self.prefix)\(job).") {
      sessions[name] = nil
      answers[name] = nil
      session.invalidateAndCancel()
      asleepAgain.removeValue(forKey: name)?()
    }
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    guard let name = session.configuration.identifier else { return }
    // The file is gone as soon as this returns.
    answers[name] = (try? String(contentsOf: location, encoding: .utf8)) ?? ""
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let name = session.configuration.identifier, sessions[name] === session else { return }
    sessions[name] = nil
    session.finishTasksAndInvalidate()
    // Before iOS hears that this is done: what follows takes a moment.
    Linger.start()
    defer {
      writeDown()
      asleepAgain.removeValue(forKey: name)?()
    }
    let text = answers.removeValue(forKey: name) ?? ""
    guard let call = Self.call(of: task) else { return }
    let status = error == nil ? (task.response as? HTTPURLResponse)?.statusCode ?? 0 : 0
    let state = status == 200 ? Self.state(in: text) : ""
    // A program that is older than this call says 404, and that is an answer too.
    if state.isEmpty, status != 404 {
      // This way is gone, and the studio is still being waited for on another one.
      if sessions.keys.contains(where: { $0.hasPrefix("\(Self.prefix)\(call.job).") }) { return }
    } else {
      drop(call.job)
    }

    if let module {
      module.sendEvent("onAnswer", ["id": call.job, "status": status, "state": state])
    } else if state == "done" {
      Making.shared.end(call.id, "ready", "Ready to watch")
      Told.tell(call, call.title, call.body)
    } else if state == "failed" {
      Making.shared.end(call.id, "failed", "Needs another try")
      Told.tell(call, call.failedTitle, call.failedBody)
    }
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    session.configuration.identifier.flatMap { asleepAgain.removeValue(forKey: $0) }?()
  }

  private static func call(of task: URLSessionTask) -> Call? {
    task.taskDescription.flatMap { try? JSONDecoder().decode(Call.self, from: Data($0.utf8)) }
  }

  /// The last thing that was said: `data: {"state":"done"}`
  static func state(in text: String) -> String {
    struct Said: Decodable { let state: String }
    guard let line = text.split(whereSeparator: \.isNewline).last(where: { $0.hasPrefix("data:") }) else { return "" }
    return (try? JSONDecoder().decode(Said.self, from: Data(line.dropFirst(5).utf8)))?.state ?? ""
  }
}

/// Which videos the person has heard about without JavaScript, so that JavaScript doesn't tell them once more.
enum Told {
  private static let key = "keepGoingTold"

  private static var all: [String] {
    get { UserDefaults.standard.stringArray(forKey: key) ?? [] }
    set { UserDefaults.standard.set(newValue, forKey: key) }
  }

  /// JavaScript has its own list, in src/lib/notify.ts, and writes these down there.
  static func take() -> [String] {
    let jobs = all
    if !jobs.isEmpty { UserDefaults.standard.removeObject(forKey: key) }
    return jobs
  }

  static func tell(_ call: Waiting.Call, _ title: String, _ body: String) {
    let center = UNUserNotificationCenter.current()
    center.getNotificationSettings { settings in
      guard settings.authorizationStatus == .authorized else { return }
      DispatchQueue.main.async {
        guard !all.contains(call.job) else { return }
        // Before it is said: iOS may end the app at any moment, and then it would be said a second time.
        all = Array((all + [call.job]).suffix(50))
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        // The same as in src/lib/notify.ts: a tap opens this video, and one from there takes the place of this one.
        content.userInfo = ["id": call.id]
        center.add(UNNotificationRequest(identifier: "news-\(call.id)", content: content, trigger: nil)) { error in
          guard error != nil else { return }
          DispatchQueue.main.async { all.removeAll { $0 == call.job } }
        }
      }
    }
  }
}

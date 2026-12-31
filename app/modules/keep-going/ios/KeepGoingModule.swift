import ExpoModulesCore

/// How the person hears about a video when the app isn't open. See docs/first-video.md.
public class KeepGoingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeepGoing")

    Events("onAnswer")

    OnStartObserving("onAnswer") {
      DispatchQueue.main.async { Waiting.shared.module = self }
    }

    // MARK: the Dynamic Island and the Lock Screen

    Function("show") { (id: String, title: String, message: String, percent: Double, left: Double, start: Bool) -> Bool in
      Making.shared.show(id, title, message, percent, left, start)
    }

    Function("end") { (id: String, how: String, message: String) in Making.shared.end(id, how, message) }

    Function("keepOnly") { (ids: [String]) in Making.shared.keepOnly(ids) }

    // MARK: the net under it, on every iPhone

    Function("wait") { (job: String, addresses: [String], headers: [String: String], note: [String: String]) in
      guard let id = note["id"], let title = note["title"], let body = note["body"] else { return }
      Waiting.shared.start(.init(job: job, id: id, title: title, body: body, failedTitle: note["failedTitle"] ?? title, failedBody: note["failedBody"] ?? body), addresses.compactMap(URL.init(string:)), headers)
    }

    Function("stopWaiting") { (job: String) in Waiting.shared.stop(job) }

    Function("takeTold") { () -> [String] in Told.take() }

    // Switched off in the phone's settings, for this app or for all of them, iOS doesn't wake the app for anything of the above.
    AsyncFunction("wakes") { () -> Bool in UIApplication.shared.backgroundRefreshStatus == .available }.runOnQueue(.main)

    Function("linger") { () in Linger.start() }
  }
}

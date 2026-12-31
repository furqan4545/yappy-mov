import UIKit

/// Keeps the app awake for a little longer after it was left or woken: long enough to start a video that is still being sent, or to look at one that is
/// done. iOS allows about half a minute.
enum Linger {
  static func start() {
    if Thread.isMainThread { begin() } else { DispatchQueue.main.async(execute: begin) }
  }

  private static func begin() {
    guard UIApplication.shared.applicationState != .active else { return }
    var token = UIBackgroundTaskIdentifier.invalid
    let end = {
      guard token != .invalid else { return }
      UIApplication.shared.endBackgroundTask(token)
      token = .invalid
    }
    token = UIApplication.shared.beginBackgroundTask(withName: "KeepGoing", expirationHandler: end)
    DispatchQueue.main.asyncAfter(deadline: .now() + 25, execute: end)
  }
}

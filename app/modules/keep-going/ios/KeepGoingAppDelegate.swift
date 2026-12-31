import ExpoModulesCore

public class KeepGoingAppDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
    // Also for what expo-file-system has sent or fetched: after the recording has arrived the video still has to be started.
    Linger.start()
    if identifier.hasPrefix(Waiting.prefix) { Waiting.shared.woken(identifier, completionHandler) } else { completionHandler() }
  }
}

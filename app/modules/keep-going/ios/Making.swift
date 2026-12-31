import ActivityKit
import Foundation

/// How far a video is, for the Dynamic Island and the Lock Screen. How it looks is in plugins/notch/Notch.swift, which has the same struct: iOS finds the
/// one through the name of the other, so both have to stay alike.
struct YappyVideo: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    enum Stage: String, Codable { case making, ready, failed }
    var stage: Stage
    var title: String
    var message: String
    var percent: Int
    /// The bar runs between these two by itself, also while the app sleeps. Not there as long as nobody knows how long it takes.
    var from: Date?
    var until: Date?
  }
  /// What the phone calls the video.
  let id: String
}

/// Our own display. Until build 15 it was the one that iOS draws for a BGContinuedProcessingTask, and there iOS writes "Task failed" itself whenever it ends
/// such a task early, which it does with nearly every video, whatever the app says. Nothing here can say that: all the words are ours.
final class Making {
  static let shared = Making()

  // Used from the JavaScript thread and from the main one.
  private let lock = NSLock()
  private var bars: [String: Creep] = [:]
  private var last: Task<Void, Never>?

  private static func open(_ id: String) -> [Activity<YappyVideo>] {
    Activity<YappyVideo>.activities.filter { $0.attributes.id == id && ($0.activityState == .active || $0.activityState == .stale) }
  }

  /// One after the other, so that an older number can't come after a newer one.
  private func inLine(_ work: @escaping @Sendable () async -> Void) {
    lock.lock()
    defer { lock.unlock() }
    last = Task { [last] in
      await last?.value
      await work()
    }
  }

  /// `left`: seconds until it is done, below 0 when that isn't known. `start`: it may be put there now, which iOS only allows while the app is in front.
  /// false: there is nothing to see.
  func show(_ id: String, _ title: String, _ message: String, _ percent: Double, _ left: Double, _ start: Bool) -> Bool {
    let there = Self.open(id)
    guard !there.isEmpty || (start && ActivityAuthorizationInfo().areActivitiesEnabled) else { return false }
    lock.lock()
    var bar = bars[id] ?? Creep(there.first?.content.state)
    let run = bar.hear(percent, left)
    bars[id] = bar
    lock.unlock()
    let state = YappyVideo.ContentState(stage: .making, title: title, message: message, percent: Int(percent.rounded()), from: run?.from, until: run?.until)
    let content = ActivityContent(state: state, staleDate: run?.until)
    if there.isEmpty {
      do {
        _ = try Activity.request(attributes: YappyVideo(id: id), content: content, pushType: nil)
        return true
      } catch {
        NSLog("[KeepGoing] Nothing in the Dynamic Island: \(error.localizedDescription)")
        return false
      }
    }
    inLine { for activity in there { await activity.update(content) } }
    return true
  }

  /// So many seconds the end of a video can still be seen on the Lock Screen and in the menu bar of the person's Mac. The phone's own notch is free at once.
  /// Until build 20 it was a quarter of an hour, and in the menu bar that looked stuck. The notification stays, so nobody misses anything.
  private static let seen = 5.0

  /// `how`: ready, failed or stopped. What was stopped is gone at once.
  func end(_ id: String, _ how: String, _ message: String) {
    lock.lock()
    bars[id] = nil
    lock.unlock()
    let there = Self.open(id)
    guard !there.isEmpty else { return }
    inLine {
      for activity in there {
        guard let stage = YappyVideo.ContentState.Stage(rawValue: how) else {
          await activity.end(nil, dismissalPolicy: .immediate)
          continue
        }
        var state = activity.content.state
        (state.stage, state.message, state.from, state.until) = (stage, message, nil, nil)
        if stage == .ready { state.percent = 100 }
        // iOS takes it away by itself then, also while the app sleeps.
        await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(.now + Self.seen))
        // Asked once more, should it still be there. Not in the line: nothing else has to wait for it.
        Task {
          try? await Task.sleep(for: .seconds(Self.seen + 1))
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
    }
  }

  /// Whenever the app is opened: what is left there of videos that aren't being made any more goes away.
  func keepOnly(_ ids: [String]) {
    let old = Activity<YappyVideo>.activities.filter { !ids.contains($0.attributes.id) }
    guard !old.isEmpty else { return }
    inLine { for activity in old { await activity.end(nil, dismissalPolicy: .immediate) } }
  }
}

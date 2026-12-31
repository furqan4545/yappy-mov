import Foundation

/// Where the bar begins and ends, so that it runs by itself, is at the right place now, and never goes back.
struct Creep {
  /// Only a video that is really there is at the end.
  static let most = 0.95

  private var from: Date?
  private var until: Date?

  /// Goes on from what is there already, after the app was started again.
  init(_ state: YappyVideo.ContentState?) {
    from = state?.from
    until = state?.until
  }

  private func shown(_ now: Date) -> Double {
    guard let from, let until, until > from else { return 0 }
    return now.timeIntervalSince(from) / until.timeIntervalSince(from)
  }

  /// nil: nobody knows how long it takes, and the bar stands where the number is.
  mutating func hear(_ percent: Double, _ left: Double, _ now: Date = .now) -> (from: Date, until: Date)? {
    guard percent.isFinite, left.isFinite, left > 0 else { return nil }
    let part = min(Self.most, max(0, percent / 100, shown(now)))
    let end = now.addingTimeInterval(max(20, left))
    let begin = end.addingTimeInterval(-max(20, left) / (1 - part))
    (from, until) = (begin, end)
    return (begin, end)
  }
}

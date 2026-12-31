// The notch (Dynamic Island) and the Lock Screen while a video is being made. plugins/notch/index.js puts this into the iPhone project.
// It runs outside the app: the bar and the time go on by themselves, also while the app sleeps.
import ActivityKit
import SwiftUI
import WidgetKit

/// The same as in modules/keep-going/ios/Making.swift. iOS finds the one through the name of the other, so both have to stay alike.
struct YappyVideo: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    enum Stage: String, Codable { case making, ready, failed }
    var stage: Stage
    var title: String
    var message: String
    var percent: Int
    var from: Date?
    var until: Date?
  }
  let id: String
}

private let yellow = Color(red: 1, green: 0.882, blue: 0.29)

@main
struct YappyWidgets: WidgetBundle {
  var body: some Widget { Notch() }
}

struct Notch: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: YappyVideo.self) { context in
      LockScreen(now: Now(context)).widgetURL(link(context))
    } dynamicIsland: { context in
      let now = Now(context)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) { Mouth(now: now).font(.title2).padding(.leading, 6) }
        DynamicIslandExpandedRegion(.trailing) { TimeLeft(now: now).font(.headline).padding(.trailing, 6) }
        DynamicIslandExpandedRegion(.center) { Text(now.state.title).font(.headline).lineLimit(1) }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 8) {
            Bar(now: now).tint(yellow)
            Text(now.message).font(.subheadline.weight(.medium)).foregroundStyle(.secondary).lineLimit(1)
          }
          .padding(.horizontal, 6)
        }
      } compactLeading: {
        Mouth(now: now)
      } compactTrailing: {
        Ring(now: now)
      } minimal: {
        Ring(now: now)
      }
      .keylineTint(yellow)
      .widgetURL(link(context))
    }
  }

  private func link(_ context: ActivityViewContext<YappyVideo>) -> URL? { URL(string: "yapperboard://video/\(context.attributes.id)") }
}

/// What is true at this moment. `late`: it takes longer than was thought, so there is no time to show any more.
private struct Now {
  let state: YappyVideo.ContentState
  let late: Bool

  init(_ context: ActivityViewContext<YappyVideo>) {
    state = context.state
    late = context.isStale
  }

  var run: ClosedRange<Date>? {
    guard state.stage == .making, !late, let from = state.from, let until = state.until, from < until else { return nil }
    return from...until
  }
  /// Where the bar stands when it doesn't run by itself.
  var part: Double { state.stage == .ready ? 1 : late ? 0.97 : min(0.97, max(0, Double(state.percent) / 100)) }
  var message: String { state.stage == .making && late ? "Still being made" : state.message }
}

private struct Mouth: View {
  let now: Now
  var body: some View {
    Image(systemName: now.state.stage == .ready ? "checkmark.circle.fill" : "mouth.fill").foregroundStyle(yellow).accessibilityLabel("Yappy.mov")
  }
}

private struct Bar: View {
  let now: Now
  var body: some View {
    if let run = now.run {
      ProgressView(timerInterval: run, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
    } else {
      ProgressView(value: now.part)
    }
  }
}

/// Fits a circle of 28 points, which is all there is when the phone lies on its side.
private struct Ring: View {
  let now: Now
  var body: some View {
    Bar(now: now).progressViewStyle(.circular).tint(yellow).frame(width: 22, height: 22).accessibilityLabel("Making your video")
  }
}

private struct TimeLeft: View {
  let now: Now
  var body: some View {
    if let run = now.run {
      Text(timerInterval: Date.now...max(Date.now, run.upperBound), countsDown: true).monospacedDigit().multilineTextAlignment(.trailing).frame(maxWidth: 64, alignment: .trailing)
    } else if now.state.stage == .making, !now.late {
      Text("\(now.state.percent)%").monospacedDigit()
    }
  }
}

private struct LockScreen: View {
  let now: Now
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Text(now.state.title).font(.headline).lineLimit(1)
        Spacer(minLength: 8)
        TimeLeft(now: now).font(.headline)
      }
      Bar(now: now).tint(scheme == .dark ? Color(red: 0.357, green: 0.447, blue: 1) : Color(red: 0.082, green: 0.188, blue: 0.878))
      Text(now.message).font(.subheadline.weight(.medium)).foregroundStyle(.secondary).lineLimit(2)
    }
    .padding(14)
  }
}

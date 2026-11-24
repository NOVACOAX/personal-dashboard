import AppIntents
import SwiftUI
import WidgetKit

// The home-screen widgets (approved mockup build3.html, section d): Water and Plants (small), Book timer (small and
// medium). Their buttons work with Hearth closed and offline; tapping elsewhere opens Hearth.

private struct Header: View {
  let icon: String
  let title: String
  let color: Color
  var trailing: String? = nil
  var body: some View {
    HStack(spacing: 5) {
      Image(systemName: icon).font(.system(size: 14, weight: .semibold))
      Text(title).font(.system(size: 13, weight: .semibold))
      Spacer(minLength: 0)
      if let trailing { Image(systemName: trailing).font(.system(size: 13)).foregroundStyle(.secondary) }
    }
    .foregroundStyle(color)
  }
}

private struct BigNumber: View {
  let number: String
  let unit: String
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 4) {
      Text(number).font(.system(size: 38, weight: .medium)).minimumScaleFactor(0.6)
      Text(unit).font(.system(size: 15)).foregroundStyle(.secondary)
    }
  }
}

private struct PillButton<I: AppIntent>: View {
  let intent: I
  let icon: String
  let label: String
  let color: Color
  var body: some View {
    Button(intent: intent) {
      HStack(spacing: 5) {
        Image(systemName: icon).font(.system(size: 14, weight: .semibold))
        Text(label).font(.system(size: 14, weight: .semibold))
      }
      .frame(maxWidth: .infinity, minHeight: 36)
    }
    .buttonStyle(.borderedProminent)
    .buttonBorderShape(.capsule)
    .tint(color)
  }
}

// MARK: Water

struct WaterView: View {
  let s: WidgetState
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Header(icon: "drop.fill", title: "Water", color: .water, trailing: s.waterPending ? "icloud.and.arrow.up" : nil)
      Spacer(minLength: 2)
      BigNumber(number: "\(s.waterGlasses)", unit: "of \(s.waterGoal)")
      Text(s.waterPending ? "glasses · waiting" : "glasses").font(.system(size: 13)).foregroundStyle(.secondary)
      Spacer(minLength: 6)
      PillButton(intent: AddGlassIntent(), icon: "plus", label: "1", color: .water)
    }
    .widgetURL(appLink("open"))
  }
}

struct WaterWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "WaterWidget", provider: HearthProvider()) { e in
      WaterView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Water")
    .description("Glasses today, and +1.")
    .supportedFamilies([.systemSmall])
  }
}

// MARK: Plants

struct PlantsView: View {
  let s: WidgetState
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Header(icon: "leaf.fill", title: "Plants", color: .plant)
      Spacer(minLength: 2)
      BigNumber(number: "\(s.plantsDue)", unit: "due")
      Text(s.plantsNext).font(.system(size: 13)).foregroundStyle(.secondary).lineLimit(1)
      Spacer(minLength: 6)
      if s.plantsAny {
        PillButton(intent: WaterAllIntent(), icon: "drop.fill", label: "Water all", color: .plant)
      }
    }
    .widgetURL(appLink("open"))
  }
}

struct PlantsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "PlantsWidget", provider: HearthProvider()) { e in
      PlantsView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Plants")
    .description("Plants due, and Water all.")
    .supportedFamilies([.systemSmall])
  }
}

// MARK: Book timer

private struct Cover: View {
  let path: String?
  let width: CGFloat
  var body: some View {
    Group {
      if let path, let img = UIImage(contentsOfFile: path) {
        Image(uiImage: img).resizable().scaledToFill()
      } else {
        ZStack {
          LinearGradient(colors: [.read, .read.opacity(0.6)], startPoint: .topLeading, endPoint: .bottomTrailing)
          Image(systemName: "book.fill").foregroundStyle(.white)
        }
      }
    }
    .frame(width: width, height: width * 1.5)
    .clipShape(RoundedRectangle(cornerRadius: 6))
  }
}

private struct RoundButton<I: AppIntent>: View {
  let intent: I
  let icon: String
  let filled: Bool
  var body: some View {
    Button(intent: intent) {
      Image(systemName: icon).font(.system(size: 16, weight: .semibold)).frame(width: 40, height: 40)
    }
    .buttonStyle(.plain)
    .foregroundStyle(filled ? Color.white : Color.read)
    .background(Circle().fill(filled ? Color.read : Color.read.opacity(0.16)))
  }
}

/// Stop opens Hearth, which asks for the page reached.
private struct StopButton: View {
  let s: WidgetState
  var body: some View {
    Link(destination: s.timerLink("stop")) {
      Image(systemName: "stop.fill").font(.system(size: 16, weight: .semibold)).frame(width: 40, height: 40)
        .foregroundStyle(.white).background(Circle().fill(Color.read))
    }
  }
}

private struct Clock: View {
  let s: WidgetState
  var body: some View {
    Group {
      if s.timerState == "running" {
        Text(timerInterval: s.clockStart...Date.distantFuture, countsDown: false)
      } else {
        Text(s.elapsedText)
      }
    }
    .font(.system(size: 26, weight: .medium).monospacedDigit())
    .minimumScaleFactor(0.6)
    .lineLimit(1)
  }
}

private struct TimerButtons: View {
  let s: WidgetState
  var body: some View {
    switch s.timerState {
    case "running":
      RoundButton(intent: TimerPauseIntent(), icon: "pause.fill", filled: false)
      StopButton(s: s)
    case "paused":
      RoundButton(intent: TimerResumeIntent(), icon: "play.fill", filled: false)
      StopButton(s: s)
    case "needsPage":
      Link(destination: s.timerLink("page")) { Text("Page?").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.read) }
    default:
      EmptyView()
    }
  }
}

struct TimerSmallView: View {
  let s: WidgetState
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .top, spacing: 10) {
        Cover(path: s.timerCover, width: 34)
        Header(icon: "book", title: "Reading", color: .read)
      }
      if s.timerState == "idle" {
        Text(s.timerHasBook ? s.timerBook : "No book yet").font(.system(size: 13)).foregroundStyle(.secondary).lineLimit(2)
        Spacer(minLength: 4)
        if s.timerHasBook { PillButton(intent: TimerStartIntent(), icon: "play.fill", label: "Start", color: .read) }
      } else {
        Clock(s: s)
        Spacer(minLength: 4)
        HStack(spacing: 8) { TimerButtons(s: s) }
      }
    }
    .widgetURL(appLink("open"))
  }
}

struct TimerMediumView: View {
  let s: WidgetState
  var body: some View {
    HStack(spacing: 14) {
      Cover(path: s.timerCover, width: 60)
      VStack(alignment: .leading, spacing: 2) {
        Header(icon: "book", title: "Reading", color: .read)
        Text(s.timerHasBook ? s.timerBook : "No book yet").font(.system(size: 16, weight: .semibold)).lineLimit(1)
        if s.timerState == "idle" {
          Text("\(s.readingMinutes) of \(s.readingGoal) min today").font(.system(size: 13)).foregroundStyle(.secondary)
        } else {
          Clock(s: s)
        }
      }
      Spacer(minLength: 0)
      if s.timerState == "idle" {
        if s.timerHasBook {
          Button(intent: TimerStartIntent()) {
            Label("Start", systemImage: "play.fill").font(.system(size: 14, weight: .semibold))
          }
          .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).tint(.read)
        }
      } else {
        VStack(spacing: 10) { TimerButtons(s: s) }
      }
    }
    .widgetURL(appLink("open"))
  }
}

struct TimerWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "TimerWidget", provider: HearthProvider()) { e in
      TimerFamilyView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Book timer")
    .description("The paper-book timer: start, pause and stop.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

private struct TimerFamilyView: View {
  @Environment(\.widgetFamily) var family
  let s: WidgetState
  var body: some View {
    if family == .systemMedium { TimerMediumView(s: s) } else { TimerSmallView(s: s) }
  }
}

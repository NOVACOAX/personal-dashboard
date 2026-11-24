import SwiftUI
import WidgetKit

// The lock-screen widgets (approved mockup build3.html, section e): display only; a tap opens Hearth. The lock screen
// draws them in one tint, so no data colours.

struct LockWaterWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "LockWaterWidget", provider: HearthProvider()) { e in
      let s = e.state
      Gauge(value: Double(min(s.waterGlasses, max(s.waterGoal, 1))), in: 0...Double(max(s.waterGoal, 1))) {
        Image(systemName: "drop.fill")
      } currentValueLabel: {
        Text("\(s.waterGlasses)/\(s.waterGoal)")
      }
      .gaugeStyle(.accessoryCircular)
      .containerBackground(.clear, for: .widget)
      .widgetURL(appLink("open"))
    }
    .configurationDisplayName("Water")
    .description("Glasses today.")
    .supportedFamilies([.accessoryCircular])
  }
}

struct LockPlantsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "LockPlantsWidget", provider: HearthProvider()) { e in
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 0) {
          Image(systemName: "leaf.fill").font(.system(size: 13))
          Text("\(e.state.plantsDue)").font(.system(size: 18, weight: .semibold))
        }
      }
      .containerBackground(.clear, for: .widget)
      .widgetURL(appLink("open"))
    }
    .configurationDisplayName("Plants due")
    .description("How many plants need water.")
    .supportedFamilies([.accessoryCircular])
  }
}

struct LockTimerWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "LockTimerWidget", provider: HearthProvider()) { e in
      let s = e.state
      VStack(alignment: .leading, spacing: 0) {
        Text(s.timerHasBook ? s.timerBook : "Book timer").font(.system(size: 13)).lineLimit(1).opacity(0.85)
        Group {
          if s.timerState == "running" {
            Text(timerInterval: s.clockStart...Date.distantFuture, countsDown: false)
          } else if s.timerState == "paused" || s.timerState == "needsPage" {
            Text(s.elapsedText)
          } else {
            Text("\(s.readingMinutes) of \(s.readingGoal) min")
          }
        }
        .font(.system(size: 20, weight: .semibold).monospacedDigit())
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .containerBackground(.clear, for: .widget)
      .widgetURL(appLink("open"))
    }
    .configurationDisplayName("Book timer")
    .description("The book and its running clock.")
    .supportedFamilies([.accessoryRectangular])
  }
}

struct LockReadingWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "LockReadingWidget", provider: HearthProvider()) { e in
      Label("Reading \(e.state.readingMinutes) of \(e.state.readingGoal) min", systemImage: "book")
        .containerBackground(.clear, for: .widget)
        .widgetURL(appLink("open"))
    }
    .configurationDisplayName("Reading today")
    .description("Minutes read today against the goal.")
    .supportedFamilies([.accessoryInline])
  }
}

@main
struct HearthWidgetsBundle: WidgetBundle {
  var body: some Widget {
    WaterWidget()
    PlantsWidget()
    TimerWidget()
    LockWaterWidget()
    LockPlantsWidget()
    LockTimerWidget()
    LockReadingWidget()
  }
}

import AppIntents
import Foundation
import WidgetKit

/// The widget buttons. Each runs in the widget extension: it queues the tap for Hearth (`TapInbox`) with the same link
/// the Android widgets send, and shows it on the widget at once. Hearth sends it, exactly once, the next time it runs.

struct AddGlassIntent: AppIntent {
  static let title: LocalizedStringResource = "Add a glass of water"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    TapInbox.add("homewidget://water/add")
    TapInbox.show { d in
      d.set((d.object(forKey: "water.glasses") as? NSNumber)?.intValue.advanced(by: 1) ?? 1, forKey: "water.glasses")
      d.set(true, forKey: "water.pending")
    }
    return .result()
  }
}

struct WaterAllIntent: AppIntent {
  static let title: LocalizedStringResource = "Water the plants"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    TapInbox.add("homewidget://plants/waterAll")
    TapInbox.show { d in
      d.set(0, forKey: "plants.due")
      d.set("All watered", forKey: "plants.next")
    }
    return .result()
  }
}

struct TimerPauseIntent: AppIntent {
  static let title: LocalizedStringResource = "Pause the book timer"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    let s = WidgetState.load()
    guard s.timerState == "running" else { return .result() }
    TapInbox.add("homewidget://timer/pause")
    let now = Date()
    TapInbox.show { d in
      d.set("paused", forKey: "timer.state")
      d.set(String(Int64(now.timeIntervalSince(s.clockStart) * 1000)), forKey: "timer.elapsedMs")
      d.set(ISO8601DateFormatter.withFraction.string(from: now), forKey: "updatedAt")
    }
    return .result()
  }
}

struct TimerResumeIntent: AppIntent {
  static let title: LocalizedStringResource = "Resume the book timer"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    guard WidgetState.load().timerState == "paused" else { return .result() }
    TapInbox.add("homewidget://timer/resume")
    TapInbox.show { d in
      d.set("running", forKey: "timer.state")
      d.set(ISO8601DateFormatter.withFraction.string(from: Date()), forKey: "updatedAt")
    }
    return .result()
  }
}

struct TimerStartIntent: AppIntent {
  static let title: LocalizedStringResource = "Start the book timer"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    let s = WidgetState.load()
    guard s.timerState == "idle", s.timerHasBook else { return .result() }
    TapInbox.add("homewidget://timer/start")
    TapInbox.show { d in
      d.set("running", forKey: "timer.state")
      d.set("0", forKey: "timer.elapsedMs")
      d.set(ISO8601DateFormatter.withFraction.string(from: Date()), forKey: "updatedAt")
    }
    return .result()
  }
}

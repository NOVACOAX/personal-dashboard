import Foundation
import SwiftUI
import WidgetKit

/// The App Group Hearth shares with its widgets (`lib/widgets/widget_actions.dart`, `appGroupId`). The Mac's is
/// team-prefixed: the Mac app has no provisioning profile (docs/handoff-mac-test.md).
#if os(macOS)
let appGroup = Bundle.main.object(forInfoDictionaryKey: "HearthAppGroup") as? String ?? ""  // $(DEVELOPMENT_TEAM).app.hearth.dashboard
#else
let appGroup = "group.app.hearth.dashboard"
#endif

/// What the app last wrote for the widgets (`lib/widgets/widget_data.dart`): the same keys as the Android widgets,
/// stored by `home_widget` in the App Group's `UserDefaults`.
struct WidgetState {
  var waterGlasses = 0
  var waterGoal = 8
  var waterPending = false
  var plantsDue = 0
  var plantsNext = "No plants yet"
  var plantsAny = false
  var readingMinutes = 0
  var readingGoal = 20
  var timerState = "idle" // idle, running, paused, needsPage
  var timerBook = ""
  var timerHasBook = false
  var timerCover: String? = nil
  var elapsedMs: Double = 0
  var startedAtMs = "0"
  var updatedAt = Date()

  static func load() -> WidgetState {
    let d = UserDefaults(suiteName: appGroup)
    var s = WidgetState()
    guard let d else { return s }
    func int(_ k: String, _ fallback: Int) -> Int { (d.object(forKey: k) as? NSNumber)?.intValue ?? fallback }
    func str(_ k: String) -> String? { d.string(forKey: k) }
    s.waterGlasses = int("water.glasses", 0)
    s.waterGoal = int("water.goalGlasses", 8)
    s.waterPending = d.bool(forKey: "water.pending")
    s.plantsDue = int("plants.due", 0)
    s.plantsNext = str("plants.next") ?? s.plantsNext
    s.plantsAny = d.bool(forKey: "plants.any")
    s.readingMinutes = int("reading.minutes", 0)
    s.readingGoal = int("reading.goalMinutes", 20)
    s.timerState = str("timer.state") ?? "idle"
    s.timerBook = str("timer.book") ?? ""
    s.timerHasBook = d.bool(forKey: "timer.hasBook")
    if let c = str("timer.cover"), !c.isEmpty, FileManager.default.fileExists(atPath: c) { s.timerCover = c }
    s.elapsedMs = Double(str("timer.elapsedMs") ?? "0") ?? 0
    s.startedAtMs = str("timer.startedAtMs") ?? "0"
    if let u = str("updatedAt"), let t = ISO8601DateFormatter.withFraction.date(from: u) ?? ISO8601DateFormatter().date(from: u) { s.updatedAt = t }
    return s
  }

  /// A link to the app for this timer (Stop, the page). It carries the timer's start (`t=`, as on Android), so the
  /// app can tell a new timer's Stop from one it already handled; a timer the app hasn't seen yet carries the time
  /// of the widget's data instead, which is new for each timer too.
  func timerLink(_ action: String) -> URL {
    let key = startedAtMs != "0" ? "t=\(startedAtMs)" : "u=\(Int64(updatedAt.timeIntervalSince1970 * 1000))"
    return URL(string: "homewidget://timer/\(action)?\(key)&homeWidget")!
  }

  /// When the running clock would have read 0:00:00 (the clock counts up from here).
  var clockStart: Date { updatedAt.addingTimeInterval(-elapsedMs / 1000) }

  /// The time read so far, for a paused timer.
  var elapsedText: String {
    let total = Int(elapsedMs / 1000)
    return String(format: "%d:%02d:%02d", total / 3600, total / 60 % 60, total % 60)
  }
}

extension ISO8601DateFormatter {
  static let withFraction: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
  }()
}

/// A widget button's tap, waiting for Hearth: one file per tap in the App Group (`pending-taps/<uuid>.json`), which
/// the app moves into its outbox with the same id the next time it runs (`lib/widgets/widget_inbox.dart`). The
/// widget shows the tap at once by updating the values it reads.
enum TapInbox {
  static func add(_ url: String) {
    guard let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else { return }
    let dir = root.appendingPathComponent("pending-taps", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let id = UUID().uuidString
    let body: [String: Any] = ["id": id, "url": url, "at": Int64(Date().timeIntervalSince1970 * 1000)]
    guard let data = try? JSONSerialization.data(withJSONObject: body) else { return }
    // Written whole, then renamed in: the app never reads half a file.
    let tmp = dir.appendingPathComponent(".\(id).tmp")
    let file = dir.appendingPathComponent("\(id).json")
    do {
      try data.write(to: tmp, options: .atomic)
      try FileManager.default.moveItem(at: tmp, to: file)
    } catch {
      try? FileManager.default.removeItem(at: tmp)
    }
  }

  /// Shows a tap on the widget before the app has seen it.
  static func show(_ change: (UserDefaults) -> Void) {
    guard let d = UserDefaults(suiteName: appGroup) else { return }
    change(d)
  }
}

/// Fixed data colours, the dashboard's `tokens.css` (light / dark).
extension Color {
  static func data(_ light: UInt32, _ dark: UInt32) -> Color {
    #if os(macOS)
    Color(NSColor(name: nil) { a in a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: dark) : NSColor(hex: light) })
    #else
    Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    #endif
  }
  static let water = data(0x1B7DCF, 0x55B6FF)
  static let plant = data(0x3B8B2F, 0x7ED36B)
  static let read = data(0xA77406, 0xEAB53E)
  static let steps = data(0x00897B, 0x4DD0C1)
  static let doom = data(0xD02A40, 0xFF5A6E)
  static let screen = data(0x5F6B86, 0x8E99B3)
  static let coding = data(0x3C55E4, 0x5F78FF)
  static let music = data(0x11895A, 0x2FCA86)
  static let watch = data(0x7A4FDF, 0xA982FF)
  static let place = data(0x74820E, 0xC6D35C)
  static let workout = data(0xD4501F, 0xFF7D55)
  /// An own habit: the app's indigo seed.
  static let custom = data(0x4C5AA9, 0xBAC3FF)
}

#if os(macOS)
extension NSColor {
  convenience init(hex: UInt32) {
    self.init(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
  }
}

/// An image from a file in the App Group (the book cover).
func fileImage(_ path: String) -> Image? { NSImage(contentsOfFile: path).map { Image(nsImage: $0) } }
#else
extension UIColor {
  convenience init(hex: UInt32) {
    self.init(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
  }
}

/// An image from a file in the App Group (the book cover).
func fileImage(_ path: String) -> Image? { UIImage(contentsOfFile: path).map { Image(uiImage: $0) } }
#endif

/// A link that opens Hearth (`home_widget` only passes links carrying `homeWidget`).
func appLink(_ action: String) -> URL { URL(string: "homewidget://\(action)?homeWidget")! }

/// One entry, redrawn whenever the app writes new data (it reloads the widgets after every tap and refresh).
struct HearthEntry: TimelineEntry {
  let date: Date
  let state: WidgetState
}

struct HearthProvider: TimelineProvider {
  func placeholder(in context: Context) -> HearthEntry { HearthEntry(date: Date(), state: WidgetState()) }
  func getSnapshot(in context: Context, completion: @escaping (HearthEntry) -> Void) {
    completion(HearthEntry(date: Date(), state: .load()))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<HearthEntry>) -> Void) {
    completion(Timeline(entries: [HearthEntry(date: Date(), state: .load())], policy: .never))
  }
}

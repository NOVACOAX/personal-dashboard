import AppIntents
import SwiftUI
import WidgetKit

// The Mac's own desktop widgets (approved mockup build4.html, section e): Today (medium, large), Streaks (medium),
// Screen time (small, medium), Steps (small) and Day strip (medium, extra large). They read what Hearth wrote at its
// last sync (`lib/widgets/widget_data.dart`, `macWidgetData`) and never call the network. Today's buttons are the
// iPhone's intents. They live in the shared folder so the iPhone can add them later.

/// One habit as Hearth wrote it (`today.habits`).
struct HabitLine: Decodable, Hashable {
  let name: String
  let icon: String
  let key: String?
  let progressText: String
  let value: Double
  let goal: Double
  let status: String
  let streak: Int
  let week: [String]

  var color: Color {
    switch key {
    case "water": return .water
    case "plants": return .plant
    case "steps": return .steps
    case "reading": return .read
    case "doom": return .doom
    case "workouts": return .workout
    default: return .custom
    }
  }

  var symbol: String {
    switch key {
    case "water": return "drop.fill"
    case "plants": return "leaf.fill"
    case "steps": return "figure.walk"
    case "reading": return "book"
    case "doom": return "iphone.gen3"
    case "workouts": return "dumbbell"
    default: return status == "met" ? "checkmark" : "circle"
    }
  }

  /// How far today is: the value against the goal; a limit (doom) fills as it is used.
  var progress: Double { goal > 0 ? min(value / goal, 1) : (status == "met" ? 1 : 0) }
}

struct TopApp: Decodable, Hashable {
  let name: String
  let minutes: Int
  let doom: Bool
}

struct StripPiece: Decodable, Hashable {
  let lane: String
  let startMin: Int
  let endMin: Int
}

/// The Mac widgets' values, on top of the phones' `WidgetState`.
struct MacState {
  var base = WidgetState()
  var habits: [HabitLine] = []
  /// Nil until Hearth has reached the dashboard once.
  var screenTotal: Int? = nil
  var doomMin = 0
  var limitMin = 60
  var top: [TopApp] = []
  var stepsToday: Int? = nil
  var stepsGoal = 8000
  var byHour: [Int] = []
  var strip: [StripPiece] = []
  var extrasAt: Date? = nil

  static func load() -> MacState {
    var s = MacState(base: .load())
    guard let d = UserDefaults(suiteName: appGroup) else { return s }
    func json<T: Decodable>(_ k: String, _ t: T.Type) -> T? {
      d.string(forKey: k).flatMap { $0.data(using: .utf8) }.flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }
    func int(_ k: String) -> Int? { (d.object(forKey: k) as? NSNumber)?.intValue }
    s.habits = json("today.habits", [HabitLine].self) ?? []
    s.screenTotal = int("screen.totalMin")
    s.doomMin = int("screen.doomMin") ?? 0
    s.limitMin = int("screen.limitMin") ?? 60
    s.top = json("screen.top", [TopApp].self) ?? []
    s.stepsToday = int("steps.today")
    s.stepsGoal = int("steps.goal") ?? 8000
    s.byHour = json("steps.byHour", [Int].self) ?? []
    s.strip = json("strip", [StripPiece].self) ?? []
    if let u = d.string(forKey: "extras.updatedAt") {
      s.extrasAt = ISO8601DateFormatter.withFraction.date(from: u) ?? ISO8601DateFormatter().date(from: u)
    }
    // Yesterday's screen time, steps and strip aren't today's (Hearth offline past midnight): show none.
    if let at = s.extrasAt, !Calendar.current.isDateInToday(at) {
      s.screenTotal = nil
      s.stepsToday = nil
      s.top = []
      s.byHour = []
      s.strip = []
      s.extrasAt = nil
    }
    return s
  }

  /// "as of 13:05" once the numbers are over an hour old (the dashboard unreachable), else nil.
  var staleText: String? {
    guard let at = extrasAt, Date().timeIntervalSince(at) > 3600 else { return nil }
    return "as of \(at.formatted(date: .omitted, time: .shortened))"
  }
}

struct MacEntry: TimelineEntry {
  let date: Date
  let state: MacState
}

/// Redrawn when Hearth writes new values; on the hour as well, so the strip's "now" line moves.
struct MacProvider: TimelineProvider {
  func placeholder(in context: Context) -> MacEntry { MacEntry(date: Date(), state: MacState()) }
  func getSnapshot(in context: Context, completion: @escaping (MacEntry) -> Void) {
    completion(MacEntry(date: Date(), state: .load()))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<MacEntry>) -> Void) {
    let next = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date().addingTimeInterval(900)
    completion(Timeline(entries: [MacEntry(date: Date(), state: .load())], policy: .after(next)))
  }
}

func minutesText(_ m: Int) -> String {
  let h = m / 60, r = m % 60
  if h == 0 { return "\(r)m" }
  return r == 0 ? "\(h)h" : "\(h)h \(r)m"
}

func grouped(_ n: Int) -> String {
  let f = NumberFormatter()
  f.numberStyle = .decimal
  f.groupingSeparator = ","
  return f.string(from: NSNumber(value: n)) ?? "\(n)"
}

private struct Ring: View {
  let progress: Double
  let color: Color
  let symbol: String
  var size: CGFloat = 32
  var body: some View {
    ZStack {
      Circle().stroke(color.opacity(0.18), lineWidth: 3.5)
      Circle().trim(from: 0, to: progress).stroke(color, style: StrokeStyle(lineWidth: 3.5, lineCap: .round)).rotationEffect(.degrees(-90))
      Image(systemName: progress >= 1 && symbol == "circle" ? "checkmark" : symbol).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(color)
    }
    .frame(width: size, height: size)
  }
}

private struct SmallButton<I: AppIntent>: View {
  let intent: I
  let icon: String
  let label: String
  let color: Color
  var body: some View {
    Button(intent: intent) {
      Label(label, systemImage: icon).font(.system(size: 12, weight: .semibold))
    }
    .buttonStyle(.bordered).buttonBorderShape(.capsule).tint(color)
  }
}

private struct NotYet: View {
  var body: some View {
    Text("Not synced yet today").font(.system(size: 12)).foregroundStyle(.secondary)
  }
}

private func todayHeader(_ trailing: String? = nil) -> some View {
  HStack {
    Header(icon: "calendar", title: "Today", color: .custom)
    if let trailing { Text(trailing).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary) }
  }
}

// MARK: Today

struct TodayMediumView: View {
  let s: MacState
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      todayHeader(Date().formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated)))
      if s.habits.isEmpty { NotYet(); Spacer() } else {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), alignment: .leading), count: 3), alignment: .leading, spacing: 6) {
          ForEach(s.habits.prefix(6), id: \.self) { h in
            HStack(spacing: 6) {
              Ring(progress: h.progress, color: h.color, symbol: h.symbol, size: 28)
              VStack(alignment: .leading, spacing: 0) {
                Text(h.key == "doom" ? "Doom" : h.name).font(.system(size: 11.5, weight: .semibold)).lineLimit(1)
                Text(h.progressText).font(.system(size: 10.5)).foregroundStyle(.secondary).lineLimit(1)
              }
            }
          }
        }
        Spacer(minLength: 0)
      }
      HStack(spacing: 6) {
        SmallButton(intent: AddGlassIntent(), icon: "plus", label: "1 glass", color: .water)
        if s.base.plantsAny { SmallButton(intent: WaterAllIntent(), icon: "drop.fill", label: "Water all", color: .plant) }
      }
    }
    .widgetURL(appLink("open"))
  }
}

struct TodayLargeView: View {
  let s: MacState
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      todayHeader(Date().formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated)))
      if s.habits.isEmpty { NotYet() }
      ForEach(s.habits.prefix(8), id: \.self) { h in
        HStack(spacing: 10) {
          Ring(progress: h.progress, color: h.color, symbol: h.symbol)
          VStack(alignment: .leading, spacing: 0) {
            Text(h.name).font(.system(size: 13, weight: .semibold))
            Text(h.streak > 0 ? "\(h.progressText) · \(h.streak) days" : h.progressText).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
          }
          Spacer(minLength: 0)
          if h.key == "water" { SmallButton(intent: AddGlassIntent(), icon: "plus", label: "1", color: .water) }
          if h.key == "plants", s.base.plantsAny { SmallButton(intent: WaterAllIntent(), icon: "drop.fill", label: "Water all", color: .plant) }
        }
      }
      Spacer(minLength: 0)
    }
    .widgetURL(appLink("open"))
  }
}

private struct TodayFamilyView: View {
  @Environment(\.widgetFamily) var family
  let s: MacState
  var body: some View {
    if family == .systemLarge { TodayLargeView(s: s) } else { TodayMediumView(s: s) }
  }
}

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "TodayWidget", provider: MacProvider()) { e in
      TodayFamilyView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Today")
    .description("Every habit with its progress, +1 glass and Water all.")
    .supportedFamilies([.systemMedium, .systemLarge])
  }
}

// MARK: Streaks

struct StreaksView: View {
  let s: MacState
  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack {
        Header(icon: "flame.fill", title: "Streaks", color: .workout)
        HStack(spacing: 4) {
          ForEach(Array(["M", "T", "W", "T", "F", "S", "S"].enumerated()), id: \.offset) { _, l in
            Text(l).font(.system(size: 9, weight: .semibold)).foregroundStyle(.secondary).frame(width: 9)
          }
        }
      }
      if s.habits.isEmpty { NotYet() }
      ForEach(s.habits.prefix(6), id: \.self) { h in
        HStack(spacing: 8) {
          Image(systemName: h.symbol).font(.system(size: 12)).foregroundStyle(h.color).frame(width: 16)
          Text(h.name).font(.system(size: 12)).lineLimit(1)
          Spacer(minLength: 4)
          HStack(spacing: 1) {
            Image(systemName: "flame.fill").font(.system(size: 10)).foregroundStyle(Color.workout)
            Text("\(h.streak)").font(.system(size: 11, weight: .semibold)).foregroundStyle(.secondary)
          }
          HStack(spacing: 4) {
            ForEach(Array(h.week.prefix(7).enumerated()), id: \.offset) { _, d in Dot(status: d, color: h.color) }
          }
        }
      }
      Spacer(minLength: 0)
    }
    .widgetURL(appLink("open"))
  }
}

private struct Dot: View {
  let status: String
  let color: Color
  var body: some View {
    Group {
      switch status {
      case "met": Circle().fill(color)
      case "missed": Circle().stroke(Color.secondary, lineWidth: 1.5)
      case "open": Circle().fill(LinearGradient(stops: [.init(color: color, location: 0.5), .init(color: color.opacity(0.18), location: 0.5)], startPoint: .leading, endPoint: .trailing))
      default: Circle().fill(Color.secondary.opacity(0.18))
      }
    }
    .frame(width: 9, height: 9)
  }
}

struct StreaksWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "StreaksWidget", provider: MacProvider()) { e in
      StreaksView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Streaks")
    .description("Each habit's streak and this week as dots.")
    .supportedFamilies([.systemMedium])
  }
}

// MARK: Screen time

private struct DoomBar: View {
  let s: MacState
  var body: some View {
    VStack(spacing: 4) {
      HStack {
        Text("Doom \(minutesText(s.doomMin))").font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.doom)
        Spacer()
        Text("of \(minutesText(s.limitMin))").font(.system(size: 12)).foregroundStyle(.secondary)
      }
      ProgressView(value: min(Double(s.doomMin) / Double(max(s.limitMin, 1)), 1)).tint(.doom)
    }
  }
}

struct ScreenSmallView: View {
  let s: MacState
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Header(icon: "hourglass", title: "Screen time", color: .screen)
      if let total = s.screenTotal {
        Text(minutesText(total)).font(.system(size: 30, weight: .semibold)).minimumScaleFactor(0.6).lineLimit(1)
        Text(s.staleText ?? "all devices today").font(.system(size: 12)).foregroundStyle(.secondary)
        Spacer(minLength: 4)
        DoomBar(s: s)
      } else { NotYet(); Spacer() }
    }
    .widgetURL(appLink("open"))
  }
}

struct ScreenMediumView: View {
  let s: MacState
  var body: some View {
    HStack(spacing: 16) {
      ScreenSmallView(s: s).frame(width: 130)
      VStack(alignment: .leading, spacing: 5) {
        Text("Top apps").font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
        ForEach(s.top, id: \.self) { a in
          HStack {
            Text(a.name).font(.system(size: 12.5)).lineLimit(1)
            Spacer(minLength: 4)
            Text(minutesText(a.minutes)).font(.system(size: 12.5).monospacedDigit())
          }
          .foregroundStyle(a.doom ? Color.doom : Color.primary)
        }
      }
    }
    .widgetURL(appLink("open"))
  }
}

private struct ScreenFamilyView: View {
  @Environment(\.widgetFamily) var family
  let s: MacState
  var body: some View {
    if family == .systemMedium { ScreenMediumView(s: s) } else { ScreenSmallView(s: s) }
  }
}

struct ScreenWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ScreenWidget", provider: MacProvider()) { e in
      ScreenFamilyView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Screen time")
    .description("Today's screen time across devices, and doom-scrolling against the limit.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

// MARK: Steps

struct StepsView: View {
  let s: MacState
  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Header(icon: "figure.walk", title: "Steps", color: .steps)
      if let today = s.stepsToday {
        Text(grouped(today)).font(.system(size: 28, weight: .semibold)).minimumScaleFactor(0.6).lineLimit(1)
        Text(s.staleText.map { "of \(grouped(s.stepsGoal)) · \($0)" } ?? "of \(grouped(s.stepsGoal))").font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
        Spacer(minLength: 4)
        let top = max(s.byHour.max() ?? 0, 1)
        HStack(alignment: .bottom, spacing: 2) {
          ForEach(Array(s.byHour.enumerated()), id: \.offset) { _, n in
            RoundedRectangle(cornerRadius: 1.5)
              .fill(n > 0 ? Color.steps : Color.secondary.opacity(0.2))
              .frame(height: max(2, 38 * CGFloat(n) / CGFloat(top)))
          }
        }
        .frame(height: 38, alignment: .bottom)
      } else { NotYet(); Spacer() }
    }
    .widgetURL(appLink("open"))
  }
}

struct StepsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "StepsWidget", provider: MacProvider()) { e in
      StepsView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Steps")
    .description("Today's steps against the goal, hour by hour.")
    .supportedFamilies([.systemSmall])
  }
}

// MARK: Day strip

private let stripLanes: [(lanes: [String], name: String, color: Color)] = [
  (["coding"], "Coding", .coding),
  (["music"], "Music", .music),
  (["watching"], "Watching", .watch),
  (["reading"], "Reading", .read),
  (["doom"], "Doom", .doom),
  (["home", "away"], "Home · away", .place),
]

private struct Lane: View {
  let pieces: [StripPiece]
  let color: Color
  let now: Int
  let height: CGFloat
  var body: some View {
    GeometryReader { g in
      ZStack(alignment: .leading) {
        RoundedRectangle(cornerRadius: 3).fill(Color.secondary.opacity(0.15))
        ForEach(pieces, id: \.self) { p in
          let x = g.size.width * CGFloat(p.startMin) / 1440
          let w = max(2, g.size.width * CGFloat(p.endMin - p.startMin) / 1440)
          Group {
            if p.lane == "away" {
              RoundedRectangle(cornerRadius: 2).stroke(color, lineWidth: 1.5)
            } else {
              RoundedRectangle(cornerRadius: 2).fill(color)
            }
          }
          .frame(width: w).offset(x: x)
        }
        Rectangle().fill(Color.primary.opacity(0.5)).frame(width: 2).offset(x: g.size.width * CGFloat(now) / 1440)
      }
    }
    .frame(height: height)
  }
}

struct StripView: View {
  @Environment(\.widgetFamily) var family
  let s: MacState
  var body: some View {
    let big = family == .systemExtraLarge
    let cal = Calendar.current.dateComponents([.hour, .minute], from: Date())
    let now = (cal.hour ?? 0) * 60 + (cal.minute ?? 0)
    VStack(alignment: .leading, spacing: big ? 10 : 3) {
      HStack {
        Header(icon: "calendar.day.timeline.left", title: big ? "Today, \(Date().formatted(.dateTime.weekday(.wide).day().month(.wide)))" : "Today", color: .custom)
        if let at = s.extrasAt {
          Text(big ? "Updated \(at.formatted(date: .omitted, time: .shortened))" : at.formatted(date: .omitted, time: .shortened))
            .font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
        }
      }
      if s.extrasAt == nil { NotYet() }
      ForEach(Array(stripLanes.enumerated()), id: \.offset) { _, l in
        let mine = s.strip.filter { l.lanes.contains($0.lane) }
        HStack(spacing: 8) {
          Text(big ? l.name : (l.name == "Home · away" ? "Home" : l.name)).font(.system(size: big ? 13 : 11)).foregroundStyle(.secondary)
            .frame(width: big ? 96 : 58, alignment: .leading)
          Lane(pieces: mine, color: l.color, now: now, height: big ? 18 : 9)
          if big {
            let total = l.lanes == ["home", "away"]
              ? mine.filter { $0.lane == "away" }.reduce(0) { $0 + $1.endMin - $1.startMin }
              : mine.reduce(0) { $0 + $1.endMin - $1.startMin }
            Text(l.lanes == ["home", "away"] ? "\(minutesText(total)) out" : minutesText(total))
              .font(.system(size: 13).monospacedDigit()).frame(width: 64, alignment: .trailing)
          }
        }
      }
      HStack(spacing: 8) {
        Spacer().frame(width: big ? 96 : 58)
        HStack {
          ForEach(big ? ["00", "03", "06", "09", "12", "15", "18", "21", "24"] : ["00", "06", "12", "18", "24"], id: \.self) { h in
            Text(h).font(.system(size: big ? 12 : 10)).foregroundStyle(.secondary)
            if h != "24" { Spacer(minLength: 0) }
          }
        }
        if big { Spacer().frame(width: 64) }
      }
      Spacer(minLength: 0)
    }
    .widgetURL(appLink("open"))
  }
}

struct StripWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "StripWidget", provider: MacProvider()) { e in
      StripView(s: e.state).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Day strip")
    .description("Today as a strip: coding, music, watching, reading, doom, home or away.")
    .supportedFamilies([.systemMedium, .systemExtraLarge])
  }
}

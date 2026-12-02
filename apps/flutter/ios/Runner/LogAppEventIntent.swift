import AppIntents
import Foundation
import Security

/// Hearth's Shortcuts action for live app tracking (approved mockup build3.html, section b): a personal automation
/// ("When Instagram is opened" / "is closed", Run Immediately) runs it, and it tells the dashboard
/// (`POST /api/ingest/app-event`). No token lives in Shortcuts: the action reads Hearth's own from the Keychain.
/// It never opens the app and finishes within a few seconds; an event it can't send waits in the App Group
/// (`pending-app-events/<clientId>.json`) and goes out, in order, with the next event or Hearth's next sync.
struct LogAppEventIntent: AppIntent {
  static let title: LocalizedStringResource = "Log app event"
  static let description = IntentDescription("Tells your dashboard that an app opened or closed, for Hearth's live app tracking.")
  static let openAppWhenRun = false

  // A default for both: a parameter without one is left on "Ask Each Time", and Shortcuts then asks for it on every
  // run (found on the iPhone). The App trigger doesn't hand the app over, so each app gets its own automation.
  @Parameter(title: "App", default: .instagram)
  var app: TrackedApp

  @Parameter(title: "Event", default: .opened)
  var event: AppEventKind

  /// For Other app: the app's name as the dashboard knows it (Settings › Live app tracking lists them).
  @Parameter(title: "Name")
  var name: String?

  static var parameterSummary: some ParameterSummary {
    When(\.$app, .equalTo, .other) {
      Summary("Log \(\.$app) \(\.$name) \(\.$event)")
    } otherwise: {
      Summary("Log \(\.$app) \(\.$event)")
    }
  }

  func perform() async throws -> some IntentResult {
    let appName = app == .other ? (name ?? "").trimmingCharacters(in: .whitespacesAndNewlines) : app.label
    // Other app with no name: nothing to tell the dashboard.
    guard !appName.isEmpty else { return .result() }
    await AppEventSender.log(app: appName, event: event.rawValue)
    return .result()
  }
}

enum AppEventKind: String, AppEnum {
  case opened, closed
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Event"
  static let caseDisplayRepresentations: [AppEventKind: DisplayRepresentation] = [.opened: "Opened", .closed: "Closed"]
}

/// The doom-scroll apps (the dashboard's default list and the iPhone apps it knows the Android twins of), the most-used
/// everyday apps (so the walk reminder sees the iPhone in use), and Other app with a typed name. The dashboard matches
/// the name against its doom list, so an app added there by the same name counts too. Keep existing cases: saved
/// automations refer to them. Hearth's guide lists these labels (`shortcutApps` in live_tracking_screen.dart).
enum TrackedApp: String, AppEnum {
  case instagram, tiktok, x, reddit, youtube, facebook, snapchat, threads
  case whatsapp, safari, chrome, messages, mail, gmail, telegram, spotify
  case photos, maps, notes, linkedin, discord, netflix, other
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "App"
  static let caseDisplayRepresentations: [TrackedApp: DisplayRepresentation] = [
    .instagram: "Instagram", .tiktok: "TikTok", .x: "X", .reddit: "Reddit", .youtube: "YouTube",
    .facebook: "Facebook", .snapchat: "Snapchat", .threads: "Threads",
    .whatsapp: "WhatsApp", .safari: "Safari", .chrome: "Chrome", .messages: "Messages", .mail: "Mail",
    .gmail: "Gmail", .telegram: "Telegram", .spotify: "Spotify", .photos: "Photos", .maps: "Maps",
    .notes: "Notes", .linkedin: "LinkedIn", .discord: "Discord", .netflix: "Netflix", .other: "Other app",
  ]

  /// The name sent to the dashboard (Other app sends its typed name instead).
  var label: String {
    switch self {
    case .instagram: "Instagram"
    case .tiktok: "TikTok"
    case .x: "X"
    case .reddit: "Reddit"
    case .youtube: "YouTube"
    case .facebook: "Facebook"
    case .snapchat: "Snapchat"
    case .threads: "Threads"
    case .whatsapp: "WhatsApp"
    case .safari: "Safari"
    case .chrome: "Chrome"
    case .messages: "Messages"
    case .mail: "Mail"
    case .gmail: "Gmail"
    case .telegram: "Telegram"
    case .spotify: "Spotify"
    case .photos: "Photos"
    case .maps: "Maps"
    case .notes: "Notes"
    case .linkedin: "LinkedIn"
    case .discord: "Discord"
    case .netflix: "Netflix"
    case .other: "Other app"
    }
  }
}

enum AppEventSender {
  static let group = "group.app.hearth.dashboard"
  static let queueDir = "pending-app-events"

  /// Queues the event, then sends everything queued, oldest first, stopping at the first that can't go.
  static func log(app: String, event: String) async {
    guard let install = keychain("installId"), let dir = queue() else {
      note(app, event, "no Hearth token or App Group")
      return
    }
    let clientId = UUID().uuidString
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let body: [String: Any] = [
      "clientId": clientId, "deviceId": install, "appName": app, "event": event,
      "at": f.string(from: Date()), "utcOffsetMin": TimeZone.current.secondsFromGMT() / 60,
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: body) else { return }
    let tmp = dir.appendingPathComponent(".\(clientId).tmp")
    do {
      try data.write(to: tmp, options: .atomic)
      try FileManager.default.moveItem(at: tmp, to: dir.appendingPathComponent("\(clientId).json"))
    } catch {
      try? FileManager.default.removeItem(at: tmp)
      note(app, event, "couldn't queue: \(error.localizedDescription)")
      return
    }
    let left = await flush(dir)
    note(app, event, left == 0 ? "sent" : "\(left) waiting")
  }

  /// The last 50 runs (time, app, event, result) in the App Group (`Library/Caches/app-events-log.txt`), readable from the Mac
  /// with devicectl, to see whether an automation ran and what it sent.
  static func note(_ app: String, _ event: String, _ result: String) {
    guard let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return }
    let url = root.appendingPathComponent("Library/Caches/app-events-log.txt")
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(app) \(event) \(result)"
    let old = (try? String(contentsOf: url, encoding: .utf8))?.split(separator: "\n").suffix(49).map(String.init) ?? []
    try? (old + [line]).joined(separator: "\n").write(to: url, atomically: true, encoding: .utf8)
  }

  private static func queue() -> URL? {
    guard let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return nil }
    let dir = root.appendingPathComponent(queueDir, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }

  /// Sends the queue in order; returns how many are still waiting.
  @discardableResult
  private static func flush(_ dir: URL) async -> Int {
    let files = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
      .filter { $0.pathExtension == "json" }
      .compactMap { url -> (URL, String, Data)? in
        guard let data = try? Data(contentsOf: url),
              let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let at = j["at"] as? String else { return nil }
        return (url, at, data)
      }
      .sorted { $0.1 < $1.1 }
    guard let (base, token) = dashboard() else { return files.count }
    let session = URLSession(configuration: {
      let c = URLSessionConfiguration.ephemeral
      c.timeoutIntervalForRequest = 6
      c.timeoutIntervalForResource = 8
      return c
    }())
    for (i, (url, _, data)) in files.enumerated() {
      var req = URLRequest(url: base.appendingPathComponent("api/ingest/app-event"))
      req.httpMethod = "POST"
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
      req.httpBody = data
      guard let (_, res) = try? await session.data(for: req), let http = res as? HTTPURLResponse else { return files.count - i }
      // Sent, or refused as malformed (it would never go): either way it leaves the queue. Anything else waits.
      if (200..<300).contains(http.statusCode) || http.statusCode == 400 {
        try? FileManager.default.removeItem(at: url)
      } else {
        return files.count - i
      }
    }
    return 0
  }

  /// Hearth's dashboard address (the Tailscale https one; iOS refuses plain http) and device token.
  private static func dashboard() -> (URL, String)? {
    guard let raw = keychain("config"), let data = raw.data(using: .utf8),
          let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let token = j["token"] as? String,
          let urls = j["urls"] as? [String],
          let first = urls.first(where: { $0.hasPrefix("https://") }), let base = URL(string: first)
    else { return nil }
    return (base, token)
  }

  /// An item `flutter_secure_storage` wrote (generic password, account = its key).
  private static func keychain(_ key: String) -> String? {
    let query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword,
      kSecAttrAccount: key,
      kSecReturnData: true,
      kSecMatchLimit: kSecMatchLimitOne,
    ]
    var out: AnyObject?
    guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }
}

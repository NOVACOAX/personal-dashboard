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

  @Parameter(title: "App", optionsProvider: TrackedAppOptions())
  var app: String

  @Parameter(title: "Event", default: .opened)
  var event: AppEventKind

  static var parameterSummary: some ParameterSummary {
    Summary("Log \(\.$app) \(\.$event)")
  }

  func perform() async throws -> some IntentResult {
    await AppEventSender.log(app: app, event: event.rawValue)
    return .result()
  }
}

enum AppEventKind: String, AppEnum {
  case opened, closed
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Event"
  static let caseDisplayRepresentations: [AppEventKind: DisplayRepresentation] = [.opened: "Opened", .closed: "Closed"]
}

/// The doom-scroll apps Hearth cached from the dashboard (`tracked-apps.json`), as the action's app picker.
struct TrackedAppOptions: DynamicOptionsProvider {
  func results() async throws -> [String] { AppEventSender.trackedApps() }
}

enum AppEventSender {
  static let group = "group.app.hearth.dashboard"
  static let queueDir = "pending-app-events"

  static func trackedApps() -> [String] {
    guard let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
          let data = try? Data(contentsOf: root.appendingPathComponent("tracked-apps.json")),
          let list = try? JSONSerialization.jsonObject(with: data) as? [String]
    else { return ["Instagram", "TikTok", "X", "Reddit", "YouTube"] }
    return list
  }

  /// Queues the event, then sends everything queued, oldest first, stopping at the first that can't go.
  static func log(app: String, event: String) async {
    guard let install = keychain("installId"), let dir = queue() else { return }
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
      return
    }
    await flush(dir)
  }

  private static func queue() -> URL? {
    guard let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return nil }
    let dir = root.appendingPathComponent(queueDir, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }

  private static func flush(_ dir: URL) async {
    guard let (base, token) = dashboard() else { return }
    let files = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [])
      .filter { $0.pathExtension == "json" }
      .compactMap { url -> (URL, String, Data)? in
        guard let data = try? Data(contentsOf: url),
              let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let at = j["at"] as? String else { return nil }
        return (url, at, data)
      }
      .sorted { $0.1 < $1.1 }
    let session = URLSession(configuration: {
      let c = URLSessionConfiguration.ephemeral
      c.timeoutIntervalForRequest = 6
      c.timeoutIntervalForResource = 8
      return c
    }())
    for (url, _, data) in files {
      var req = URLRequest(url: base.appendingPathComponent("api/ingest/app-event"))
      req.httpMethod = "POST"
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
      req.httpBody = data
      guard let (_, res) = try? await session.data(for: req), let http = res as? HTTPURLResponse else { return }
      // Sent, or refused as malformed (it would never go): either way it leaves the queue. Anything else waits.
      if (200..<300).contains(http.statusCode) || http.statusCode == 400 {
        try? FileManager.default.removeItem(at: url)
      } else {
        return
      }
    }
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

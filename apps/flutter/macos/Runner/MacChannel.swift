import Cocoa
import FlutterMacOS
import ServiceManagement
import WidgetKit
import IOKit
import IOKit.pwr_mgt
import UserNotifications

/// Hearth's `pd/mac` channel: what Dart asks of the Mac (lib/mac/mac_channel.dart), and the Mac's events for Dart
/// (`wake` after sleep, `url` for a widget's link, `notification` for a tap on one of Hearth's notifications).
final class MacChannel: NSObject, UNUserNotificationCenterDelegate {
  /// Team-prefixed (`$(DEVELOPMENT_TEAM).app.hearth.dashboard`, from Info.plist): the Mac app has no provisioning profile.
  static let appGroup = Bundle.main.object(forInfoDictionaryKey: "HearthAppGroup") as? String ?? ""
  static let helperPlist = "app.hearth.dashboard.screentime.plist"

  private let channel: FlutterMethodChannel
  /// `pd/screen`: the display stays on while the reader is open (build 5).
  private let screen: FlutterMethodChannel
  private var awake: IOPMAssertionID = 0
  /// A widget link that started Hearth before Dart was listening.
  private var pendingUrl: String?
  /// Notification taps that came before the reminder listener was listening (a tap that launched Hearth).
  private var pendingTaps: [[String: Any]] = []
  /// The reminder listener has subscribed to taps (`notificationsReady`). Not tied to the window: a login item starts
  /// with none, and taps must still reach Dart.
  private var tapsReady = false
  /// Category registration and the `add` that uses it run in order here, so two notifications never race to
  /// register their categories over each other.
  private let notifyQueue = DispatchQueue(label: "hearth.notify")
  /// Each notification's click URL, by id, for a tap on its body.
  private var clickUrls: [String: String] = [:]
  private weak var app: AppDelegate?

  init(messenger: FlutterBinaryMessenger, app: AppDelegate) {
    channel = FlutterMethodChannel(name: "pd/mac", binaryMessenger: messenger)
    screen = FlutterMethodChannel(name: "pd/screen", binaryMessenger: messenger)
    self.app = app
    super.init()
    screen.setMethodCallHandler { [weak self] call, result in
      guard call.method == "keepOn", let self else { return result(FlutterMethodNotImplemented) }
      let on = (call.arguments as? [String: Any])?["on"] as? Bool ?? false
      if on, self.awake == 0 {
        IOPMAssertionCreateWithName(kIOPMAssertionTypeNoDisplaySleep as CFString, IOPMAssertionLevel(kIOPMAssertionLevelOn), "Reading in Hearth" as CFString, &self.awake)
      } else if !on, self.awake != 0 {
        IOPMAssertionRelease(self.awake)
        self.awake = 0
      }
      result(true)
    }
    channel.setMethodCallHandler { [weak self] call, result in self?.handle(call, result) }
    // Set before launch finishes, so a tap that launched Hearth still reaches it.
    UNUserNotificationCenter.current().delegate = self
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(didWake), name: NSWorkspace.didWakeNotification, object: nil)
  }

  @objc private func didWake() { channel.invokeMethod("wake", arguments: nil) }

  /// A `homewidget://` link from a widget: straight to Dart if it runs, else kept for `initialUrl`.
  func open(url: URL) {
    if pendingUrl == nil, !(app?.dartReady ?? false) { pendingUrl = url.absoluteString; return }
    channel.invokeMethod("url", arguments: url.absoluteString)
  }

  // ---- notifications ----

  /// Hearth's own notifications show while it is in front too.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .sound])
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let id = response.notification.request.identifier
    var tap: [String: Any] = ["id": id]
    switch response.actionIdentifier {
    case UNNotificationDefaultActionIdentifier:
      let info = response.notification.request.content.userInfo
      if let s = (info["clickUrl"] as? String) ?? clickUrls[id], let u = URL(string: s) { NSWorkspace.shared.open(u) }
    case UNNotificationDismissActionIdentifier:
      completionHandler()
      return
    default:
      tap["buttonId"] = response.actionIdentifier
    }
    if tapsReady { channel.invokeMethod("notification", arguments: tap) } else { pendingTaps.append(tap) }
    completionHandler()
  }

  private func categories() -> Set<UNNotificationCategory> {
    let sem = DispatchSemaphore(value: 0)
    var have = Set<UNNotificationCategory>()
    UNUserNotificationCenter.current().getNotificationCategories { have = $0; sem.signal() }
    sem.wait()
    return have
  }

  /// A category per distinct set of buttons; the id is the button ids and labels joined. Runs on `notifyQueue`.
  private func category(for buttons: [[String: String]]) -> String? {
    guard !buttons.isEmpty else { return nil }
    let id = "pd:" + buttons.map { "\($0["id"] ?? "")=\($0["label"] ?? "")" }.joined(separator: "|")
    var have = categories()
    if !have.contains(where: { $0.identifier == id }) {
      let actions = buttons.map { UNNotificationAction(identifier: $0["id"] ?? "", title: $0["label"] ?? "", options: []) }
      have.insert(UNNotificationCategory(identifier: id, actions: actions, intentIdentifiers: [], options: []))
      UNUserNotificationCenter.current().setNotificationCategories(have)
      // setNotificationCategories applies later: wait (briefly) until it reads back, or the banner shows no buttons.
      for _ in 0..<20 where !categories().contains(where: { $0.identifier == id }) { Thread.sleep(forTimeInterval: 0.05) }
    }
    return id
  }

  private func notify(_ a: [String: Any], _ result: @escaping FlutterResult) {
    guard let id = a["id"] as? String else { return result(nil) }
    let content = UNMutableNotificationContent()
    content.title = a["title"] as? String ?? ""
    content.body = a["body"] as? String ?? ""
    content.sound = .default
    if let u = a["clickUrl"] as? String {
      content.userInfo = ["clickUrl": u]
      clickUrls[id] = u
    }
    let buttons = (a["buttons"] as? [[String: String]]) ?? []
    notifyQueue.async {
      if let c = self.category(for: buttons) { content.categoryIdentifier = c }
      let sem = DispatchSemaphore(value: 0)
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil)) { err in
        if let err { HearthLog.write("notify failed: \(err.localizedDescription)") }
        DispatchQueue.main.async { result(nil) }
        sem.signal()
      }
      // The next notification's categories wait for this one to be added.
      sem.wait()
    }
  }

  /// Whether Hearth may show notifications. With `ask`, a first call shows macOS's prompt; without, it only reads.
  private func notifyAuth(ask: Bool, _ result: @escaping FlutterResult) {
    let center = UNUserNotificationCenter.current()
    let answer: (UNAuthorizationStatus) -> Void = { s in
      let str: String
      switch s {
      case .authorized, .provisional: str = "authorized"
      case .denied: str = "denied"
      default: str = "notDetermined"
      }
      DispatchQueue.main.async { result(str) }
    }
    center.getNotificationSettings { settings in
      guard ask, settings.authorizationStatus == .notDetermined else { return answer(settings.authorizationStatus) }
      center.requestAuthorization(options: [.alert, .sound]) { _, _ in
        center.getNotificationSettings { answer($0.authorizationStatus) }
      }
    }
  }

  // ---- presence ----

  /// Seconds since the last keyboard or mouse input: IOHIDSystem's HIDIdleTime, in nanoseconds.
  private func idleSeconds() -> Int {
    let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOHIDSystem"))
    guard service != 0 else { return 0 }
    defer { IOObjectRelease(service) }
    guard let v = IORegistryEntryCreateCFProperty(service, "HIDIdleTime" as CFString, kCFAllocatorDefault, 0)?
      .takeRetainedValue() as? NSNumber else { return 0 }
    return Int(v.uint64Value / 1_000_000_000)
  }

  /// Some other process holds a "keep the display awake" assertion: how video players keep the screen on. Hearth's
  /// own pid is left out, so its reader ("Reading in Hearth") never counts as video, and so is `caffeinate`: keep-awake
  /// tools (a coding agent's, `caffeinate -d`) hold it for hours with no video playing.
  private func videoPlaying() -> Bool {
    var out: Unmanaged<CFDictionary>?
    guard IOPMCopyAssertionsByProcess(&out) == kIOReturnSuccess, let dict = out?.takeRetainedValue() as? [NSNumber: [[String: Any]]]
    else { return false }
    let me = ProcessInfo.processInfo.processIdentifier
    let types: Set<String> = ["PreventUserIdleDisplaySleep", "NoDisplaySleepAssertion"]
    return dict.contains { pid, list in
      pid.int32Value != me && list.contains {
        types.contains($0["AssertType"] as? String ?? "") && ($0["AssertName"] as? String) != "caffeinate command-line tool"
      }
    }
  }

  private func status(_ s: SMAppService.Status) -> String {
    switch s {
    case .enabled: return "enabled"
    case .requiresApproval: return "requiresApproval"
    case .notRegistered: return "notRegistered"
    case .notFound: return "notFound"
    @unknown default: return "unknown"
    }
  }

  private func handle(_ call: FlutterMethodCall, _ result: @escaping FlutterResult) {
    switch call.method {
    case "initialUrl":
      app?.dartReady = true
      result(pendingUrl)
      pendingUrl = nil
    case "notificationsReady":
      tapsReady = true
      for t in pendingTaps { channel.invokeMethod("notification", arguments: t) }
      pendingTaps = []
      result(nil)
    case "idleSeconds":
      result(idleSeconds())
    case "videoPlaying":
      result(videoPlaying())
    case "notifyAuth":
      notifyAuth(ask: (call.arguments as? [String: Any])?["ask"] as? Bool ?? true, result)
    case "notify":
      notify(call.arguments as? [String: Any] ?? [:], result)
    case "withdraw":
      let ids = call.arguments as? [String] ?? []
      let center = UNUserNotificationCenter.current()
      center.removeDeliveredNotifications(withIdentifiers: ids)
      center.removePendingNotificationRequests(withIdentifiers: ids)
      for id in ids { clickUrls[id] = nil }
      result(nil)
    case "registerLoginItem":
      let s = SMAppService.mainApp
      if s.status != .enabled { try? s.register() }
      result(status(s.status))
    case "showWindow":
      app?.showWindow()
      result(nil)
    case "writeWidgetData":
      let d = UserDefaults(suiteName: MacChannel.appGroup)
      for (k, v) in (call.arguments as? [String: Any]) ?? [:] { d?.set(v, forKey: k) }
      result(nil)
    case "reloadWidgets":
      WidgetCenter.shared.reloadAllTimelines()
      result(nil)
    case "helperStatus":
      result(status(SMAppService.agent(plistName: MacChannel.helperPlist).status))
    case "registerHelper":
      let a = SMAppService.agent(plistName: MacChannel.helperPlist)
      do { try a.register() } catch { NSLog("Hearth: helper register failed: \(error)") }
      result(status(a.status))
    case "openFullDiskAccess":
      // macOS credits the bundled helper to Hearth.app, so that is what goes in the list (docs/handoff-mac-test.md).
      if let u = URL(string: "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles") {
        NSWorkspace.shared.open(u)
      }
      NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
      result(nil)
    case "appGroupPath":
      result(FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: MacChannel.appGroup)?.path)
    case "openUrl":
      if let s = call.arguments as? String, let u = s.hasPrefix("/") ? URL(fileURLWithPath: s) : URL(string: s) {
        NSWorkspace.shared.open(u)
      }
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }
}

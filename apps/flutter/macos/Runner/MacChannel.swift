import Cocoa
import FlutterMacOS
import ServiceManagement
import WidgetKit
import IOKit.pwr_mgt

/// Hearth's `pd/mac` channel: what Dart asks of the Mac (lib/mac/mac_channel.dart), and the Mac's events for Dart
/// (`wake` after sleep, `url` for a widget's link).
final class MacChannel: NSObject {
  /// Team-prefixed (`$(DEVELOPMENT_TEAM).app.hearth.dashboard`, from Info.plist): the Mac app has no provisioning profile.
  static let appGroup = Bundle.main.object(forInfoDictionaryKey: "HearthAppGroup") as? String ?? ""
  static let helperPlist = "app.hearth.dashboard.screentime.plist"

  private let channel: FlutterMethodChannel
  /// `pd/screen`: the display stays on while the reader is open (build 5).
  private let screen: FlutterMethodChannel
  private var awake: IOPMAssertionID = 0
  /// A widget link that started Hearth before Dart was listening.
  private var pendingUrl: String?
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
    NSWorkspace.shared.notificationCenter.addObserver(
      self, selector: #selector(didWake), name: NSWorkspace.didWakeNotification, object: nil)
  }

  @objc private func didWake() { channel.invokeMethod("wake", arguments: nil) }

  /// A `homewidget://` link from a widget: straight to Dart if it runs, else kept for `initialUrl`.
  func open(url: URL) {
    if pendingUrl == nil, !(app?.dartReady ?? false) { pendingUrl = url.absoluteString; return }
    channel.invokeMethod("url", arguments: url.absoluteString)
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

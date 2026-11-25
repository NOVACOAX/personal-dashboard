import Cocoa
import FlutterMacOS
import ServiceManagement

/// Hearth on the Mac keeps running with no window and no menu-bar icon (build 4, the user). Started as a login item it
/// opens no window; closing the window hides it and its Dock icon; opening Hearth again brings both back.
@main
class AppDelegate: FlutterAppDelegate, NSWindowDelegate {
  var macChannel: MacChannel?
  /// Dart asked for the launch link, so later links can go straight to it.
  var dartReady = false
  private var activity: NSObjectProtocol?

  override func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  override func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

  /// `Hearth --unregister-services` (tool/install_mac_app.sh, on the copy being replaced): drops this copy's login
  /// item and Screen Time agent, so the new copy registers its own, then quits.
  override func applicationWillFinishLaunching(_ notification: Notification) {
    guard CommandLine.arguments.contains("--unregister-services") else { return }
    let agent = SMAppService.agent(plistName: MacChannel.helperPlist)
    for s in [agent, SMAppService.mainApp] where s.status != .notRegistered {
      do { try s.unregister() } catch { print("Hearth: unregister failed: \(error)") }
    }
    HearthLog.write("unregistered the login item and the Screen Time agent of \(Bundle.main.bundlePath)")
    exit(0)
  }

  override func applicationDidFinishLaunching(_ notification: Notification) {
    // The hourly sync, the re-sign check and the widgets' queue watcher run on timers: no App Nap for them.
    activity = ProcessInfo.processInfo.beginActivity(
      options: [.userInitiatedAllowingIdleSystemSleep],
      reason: "Hearth syncs every hour and sends widget taps")
    mainFlutterWindow?.delegate = self
    let event = NSAppleEventManager.shared().currentAppleEvent
    let asLoginItem = event?.eventID == kAEOpenApplication
      && event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    // `--hidden` starts Hearth as a login item does (no window), to check that it works headless.
    let hidden = asLoginItem || CommandLine.arguments.contains("--hidden")
    HearthLog.write("launch loginItem=\(asLoginItem) hidden=\(hidden) event=\(event.map { String($0.eventID) } ?? "none")")
    if hidden {
      NSApp.setActivationPolicy(.accessory)
    } else {
      showWindow()
    }
  }

  /// The window and the Dock icon, in front.
  func showWindow() {
    NSApp.setActivationPolicy(.regular)
    mainFlutterWindow?.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  /// Closing the window only hides it: Hearth keeps syncing, with no Dock icon.
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    sender.orderOut(nil)
    NSApp.setActivationPolicy(.accessory)
    return false
  }

  override func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    showWindow()
    return true
  }

  override func application(_ application: NSApplication, open urls: [URL]) {
    for u in urls where u.scheme == "homewidget" {
      macChannel?.open(url: u)
      showWindow()
    }
  }
}

/// A line in ~/Library/Logs/Hearth.log (launches, for checking the login item).
enum HearthLog {
  static func write(_ s: String) {
    let url = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/Hearth.log")
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(s)\n"
    if let h = try? FileHandle(forWritingTo: url) {
      h.seekToEndOfFile()
      h.write(line.data(using: .utf8)!)
      try? h.close()
    } else {
      try? line.write(to: url, atomically: true, encoding: .utf8)
    }
  }
}

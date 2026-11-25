import Cocoa
import FlutterMacOS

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

  override func applicationDidFinishLaunching(_ notification: Notification) {
    // The hourly sync, the re-sign check and the widgets' queue watcher run on timers: no App Nap for them.
    activity = ProcessInfo.processInfo.beginActivity(
      options: [.userInitiatedAllowingIdleSystemSleep],
      reason: "Hearth syncs every hour and sends widget taps")
    mainFlutterWindow?.delegate = self
    let event = NSAppleEventManager.shared().currentAppleEvent
    let asLoginItem = event?.eventID == kAEOpenApplication
      && event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    HearthLog.write("launch loginItem=\(asLoginItem) event=\(event.map { String($0.eventID) } ?? "none")")
    if asLoginItem {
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

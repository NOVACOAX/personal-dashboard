import Cocoa
import FlutterMacOS

class MainFlutterWindow: NSWindow {
  override func awakeFromNib() {
    // Hearth's own engine, started now: a FlutterViewController starts its engine only when its view is about to
    // appear, and a login-item launch never shows the window (Hearth then never synced until opened). Headless
    // execution keeps Dart running while the window is closed.
    let engine = FlutterEngine(name: "hearth", project: nil, allowHeadlessExecution: true)
    RegisterGeneratedPlugins(registry: engine)
    if let app = NSApp.delegate as? AppDelegate {
      app.macChannel = MacChannel(messenger: engine.binaryMessenger, app: app)
    }
    engine.run(withEntrypoint: nil)

    let flutterViewController = FlutterViewController(engine: engine, nibName: nil, bundle: nil)
    let windowFrame = self.frame
    self.contentViewController = flutterViewController
    self.setFrame(windowFrame, display: true)
    self.title = "Hearth"
    self.minSize = NSSize(width: 420, height: 560)
    self.setFrameAutosaveName("Hearth")

    super.awakeFromNib()
  }
}

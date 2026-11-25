import Cocoa
import FlutterMacOS

class MainFlutterWindow: NSWindow {
  override func awakeFromNib() {
    let flutterViewController = FlutterViewController()
    let windowFrame = self.frame
    self.contentViewController = flutterViewController
    self.setFrame(windowFrame, display: true)
    self.minSize = NSSize(width: 420, height: 560)
    self.setFrameAutosaveName("Hearth")

    RegisterGeneratedPlugins(registry: flutterViewController)
    if let app = NSApp.delegate as? AppDelegate {
      app.macChannel = MacChannel(messenger: flutterViewController.engine.binaryMessenger, app: app)
    }

    super.awakeFromNib()
  }
}

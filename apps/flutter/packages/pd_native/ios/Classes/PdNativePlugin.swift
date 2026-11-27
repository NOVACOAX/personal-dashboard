import Flutter
import UIKit

/// Registers Hearth's iOS channels on every Flutter engine: the app's, the background sync's and the widgets'.
/// `pd/health` reads Apple Health; `pd/app` opens another app by its link (Shortcuts, for Live app tracking).
public class PdNativePlugin: NSObject, FlutterPlugin {
  private var health: HealthChannel?

  public static func register(with registrar: FlutterPluginRegistrar) {
    let plugin = PdNativePlugin()
    plugin.health = HealthChannel(messenger: registrar.messenger())
    let app = FlutterMethodChannel(name: "pd/app", binaryMessenger: registrar.messenger())
    app.setMethodCallHandler { call, result in
      guard call.method == "openUrl", let s = (call.arguments as? [String: Any])?["url"] as? String, let url = URL(string: s) else {
        return result(FlutterMethodNotImplemented)
      }
      DispatchQueue.main.async {
        UIApplication.shared.open(url) { ok in result(ok) }
      }
    }
    // `pd/screen`: the screen stays on while the reader is open (build 5).
    let screen = FlutterMethodChannel(name: "pd/screen", binaryMessenger: registrar.messenger())
    screen.setMethodCallHandler { call, result in
      guard call.method == "keepOn" else { return result(FlutterMethodNotImplemented) }
      let on = (call.arguments as? [String: Any])?["on"] as? Bool ?? false
      DispatchQueue.main.async {
        UIApplication.shared.isIdleTimerDisabled = on
        result(true)
      }
    }
    registrar.publish(plugin)
  }
}

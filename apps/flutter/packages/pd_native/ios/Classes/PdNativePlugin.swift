import Flutter
import UIKit

/// Registers Hearth's iOS channel on every Flutter engine: the app's, the background sync's and the widgets'.
public class PdNativePlugin: NSObject, FlutterPlugin {
  private var health: HealthChannel?

  public static func register(with registrar: FlutterPluginRegistrar) {
    let plugin = PdNativePlugin()
    plugin.health = HealthChannel(messenger: registrar.messenger())
    registrar.publish(plugin)
  }
}

package app.hearth.dashboard.pd_native

import io.flutter.embedding.engine.plugins.FlutterPlugin
import io.flutter.embedding.engine.plugins.activity.ActivityAware
import io.flutter.embedding.engine.plugins.activity.ActivityPluginBinding

/** Registers the app's two channels on every Flutter engine: the app's and WorkManager's background one. */
class PdNativePlugin : FlutterPlugin, ActivityAware {
  private var usage: UsageChannel? = null
  private var health: HealthChannel? = null
  private var screen: ScreenChannel? = null

  override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
    usage = UsageChannel(binding.applicationContext, binding.binaryMessenger)
    health = HealthChannel(binding.applicationContext, binding.binaryMessenger)
    screen = ScreenChannel(binding.binaryMessenger)
  }

  override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) {
    usage?.dispose()
    health?.dispose()
    screen?.dispose()
    usage = null
    health = null
    screen = null
  }

  // Only the app's engine has an activity: Health Connect's permission dialog needs one.
  override fun onAttachedToActivity(binding: ActivityPluginBinding) { health?.attach(binding); screen?.attach(binding.activity) }
  override fun onReattachedToActivityForConfigChanges(binding: ActivityPluginBinding) { health?.attach(binding); screen?.attach(binding.activity) }
  override fun onDetachedFromActivityForConfigChanges() { health?.detach(); screen?.attach(null) }
  override fun onDetachedFromActivity() { health?.detach(); screen?.attach(null) }
}

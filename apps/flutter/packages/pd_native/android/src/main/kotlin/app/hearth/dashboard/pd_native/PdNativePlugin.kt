package app.hearth.dashboard.pd_native

import io.flutter.embedding.engine.plugins.FlutterPlugin

/** Registers the app's channels on every Flutter engine: the app's and WorkManager's background one. */
class PdNativePlugin : FlutterPlugin {
  private var usage: UsageChannel? = null

  override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
    usage = UsageChannel(binding.applicationContext, binding.binaryMessenger)
  }

  override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) {
    usage?.dispose()
    usage = null
  }
}

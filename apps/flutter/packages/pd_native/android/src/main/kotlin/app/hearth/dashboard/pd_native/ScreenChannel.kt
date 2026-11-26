package app.hearth.dashboard.pd_native

import android.app.Activity
import android.view.WindowManager
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel

/** `pd/screen`: keeps the screen on while the reader is open (build 5). Only the app's engine has an activity. */
class ScreenChannel(messenger: BinaryMessenger) {
  private val channel = MethodChannel(messenger, "pd/screen")
  private var activity: Activity? = null

  init {
    channel.setMethodCallHandler { call, result ->
      if (call.method != "keepOn") return@setMethodCallHandler result.notImplemented()
      val on = call.argument<Boolean>("on") ?: false
      val a = activity ?: return@setMethodCallHandler result.success(false)
      a.runOnUiThread {
        if (on) a.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else a.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        result.success(true)
      }
    }
  }

  fun attach(a: Activity?) { activity = a }
  fun dispose() { channel.setMethodCallHandler(null) }
}

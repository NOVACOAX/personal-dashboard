package app.hearth.dashboard.pd_native

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Process
import android.provider.Settings
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/** `pd/usage`: Android screen time from UsageStatsManager, plus app names and icons. */
class UsageChannel(private val context: Context, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
  private val channel = MethodChannel(messenger, "pd/usage")
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

  init { channel.setMethodCallHandler(this) }

  fun dispose() {
    channel.setMethodCallHandler(null)
    scope.cancel()
  }

  override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
    when (call.method) {
      "hasAccess" -> result.success(hasAccess())
      "openAccessSettings" -> {
        openAccessSettings()
        result.success(null)
      }
      "homePackage" -> result.success(homePackage())
      "queryEvents" -> background(result) {
        queryEvents(call.argument<Number>("startMs")!!.toLong(), call.argument<Number>("endMs")!!.toLong())
      }
      "labels" -> background(result) { labels(call.argument<List<String>>("pkgs") ?: emptyList()) }
      "iconPng" -> background(result) { iconPng(call.argument<String>("pkg")!!) }
      else -> result.notImplemented()
    }
  }

  /** Run off the main thread (a week of events can be large), answer on it. */
  private fun background(result: MethodChannel.Result, work: () -> Any?) {
    scope.launch {
      try {
        result.success(withContext(Dispatchers.IO) { work() })
      } catch (e: Exception) {
        result.error("usage", e.message, null)
      }
    }
  }

  private fun hasAccess(): Boolean {
    val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    return if (mode == AppOpsManager.MODE_DEFAULT) {
      context.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED
    } else {
      mode == AppOpsManager.MODE_ALLOWED
    }
  }

  private fun openAccessSettings() {
    // Straight to this app's switch where the phone supports it, else the list of apps.
    val direct = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(direct)
    } catch (e: Exception) {
      context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  private fun homePackage(): String? {
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    return context.packageManager.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
  }

  private fun queryEvents(startMs: Long, endMs: Long): List<Map<String, Any>> {
    val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val events = usm.queryEvents(startMs, endMs)
    val out = ArrayList<Map<String, Any>>()
    val e = UsageEvents.Event()
    while (events.hasNextEvent()) {
      events.getNextEvent(e)
      when (e.eventType) {
        UsageEvents.Event.ACTIVITY_RESUMED, UsageEvents.Event.ACTIVITY_PAUSED,
        UsageEvents.Event.SCREEN_NON_INTERACTIVE, UsageEvents.Event.DEVICE_SHUTDOWN ->
          out.add(mapOf("pkg" to e.packageName, "type" to e.eventType, "ts" to e.timeStamp))
      }
    }
    return out
  }

  private fun labels(pkgs: List<String>): Map<String, String> {
    val pm = context.packageManager
    return pkgs.mapNotNull { p ->
      try {
        p to pm.getApplicationLabel(pm.getApplicationInfo(p, 0)).toString()
      } catch (e: PackageManager.NameNotFoundException) {
        null
      }
    }.toMap()
  }

  private fun iconPng(pkg: String): ByteArray? {
    val drawable = try {
      context.packageManager.getApplicationIcon(pkg)
    } catch (e: PackageManager.NameNotFoundException) {
      return null
    }
    val size = 96
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, size, size)
    drawable.draw(Canvas(bitmap))
    return ByteArrayOutputStream().use { out ->
      bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
      out.toByteArray()
    }
  }
}

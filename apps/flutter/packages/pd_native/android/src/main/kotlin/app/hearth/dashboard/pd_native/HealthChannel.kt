package app.hearth.dashboard.pd_native

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import io.flutter.embedding.engine.plugins.activity.ActivityPluginBinding
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.PluginRegistry
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import kotlin.reflect.KClass

/**
 * `pd/health`: Health Connect. Steps, heart rate, distance and active energy come from Health Connect's own
 * aggregates (it already picks one source per minute when a watch and the phone both count), never raw records.
 */
class HealthChannel(private val context: Context, messenger: BinaryMessenger) :
  MethodChannel.MethodCallHandler, PluginRegistry.ActivityResultListener {
  private val channel = MethodChannel(messenger, "pd/health")
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var activity: ActivityPluginBinding? = null
  private var pending: MethodChannel.Result? = null
  private val contract = PermissionController.createRequestPermissionResultContract()

  init { channel.setMethodCallHandler(this) }

  fun dispose() {
    channel.setMethodCallHandler(null)
    scope.cancel()
  }

  fun attach(binding: ActivityPluginBinding) {
    activity = binding
    binding.addActivityResultListener(this)
  }

  fun detach() {
    activity?.removeActivityResultListener(this)
    activity = null
  }

  private fun sdkStatus() = HealthConnectClient.getSdkStatus(context, PROVIDER)
  private val client by lazy { HealthConnectClient.getOrCreate(context) }

  override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
    when (call.method) {
      "status" -> result.success(
        when (sdkStatus()) {
          HealthConnectClient.SDK_AVAILABLE -> "installed"
          HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_needed"
          else -> "not_installed"
        },
      )
      "openSettings" -> {
        openSettings()
        result.success(null)
      }
      "granted" -> run(result) { client.permissionController.getGrantedPermissions().toList() }
      "requestPermissions" -> requestPermissions(call.argument<List<String>>("permissions") ?: emptyList(), result)
      "buckets" -> run(result) {
        buckets(call.argument<String>("metric")!!, at(call, "startMs"), at(call, "endMs"), (call.argument<Number>("bucketSec")!!).toLong())
      }
      "samples" -> run(result) { samples(call.argument<String>("metric")!!, at(call, "startMs"), at(call, "endMs")) }
      "workouts" -> run(result) { workouts(at(call, "startMs"), at(call, "endMs")) }
      else -> result.notImplemented()
    }
  }

  private fun at(call: MethodCall, key: String): Instant = Instant.ofEpochMilli(call.argument<Number>(key)!!.toLong())

  /** Health Connect calls are suspend functions; a read-quota error comes back as code "quota". */
  private fun run(result: MethodChannel.Result, work: suspend () -> Any?) {
    scope.launch {
      try {
        result.success(work())
      } catch (e: Exception) {
        // The whole trace goes to logcat (adb logcat -s pd/health): Health Connect's errors rarely say which call.
        Log.w(TAG, "Health Connect call failed", e)
        val msg = e.message ?: e.javaClass.simpleName
        val quota = msg.contains("quota", ignoreCase = true) || msg.contains("rate limit", ignoreCase = true)
        result.error(if (quota) "quota" else if (e is SecurityException) "denied" else "health", msg, null)
      }
    }
  }

  private fun openSettings() {
    val intent = if (sdkStatus() == HealthConnectClient.SDK_AVAILABLE) {
      Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
    } else {
      Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$PROVIDER"))
    }
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
      context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$PROVIDER")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  private fun requestPermissions(perms: List<String>, result: MethodChannel.Result) {
    val act: Activity? = activity?.activity
    if (act == null) {
      result.error("no_activity", "Open the app to grant Health Connect access", null)
      return
    }
    if (pending != null) {
      result.error("busy", "A permission request is already open", null)
      return
    }
    pending = result
    act.startActivityForResult(contract.createIntent(act, perms.toSet()), REQUEST)
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
    if (requestCode != REQUEST) return false
    val result = pending ?: return true
    pending = null
    // The contract's answer only lists what this dialog granted; ask for the full set.
    contract.parseResult(resultCode, data)
    run(result) { client.permissionController.getGrantedPermissions().toList() }
    return true
  }

  private suspend fun buckets(metric: String, start: Instant, end: Instant, bucketSec: Long): List<Map<String, Any?>> {
    val metrics: Set<AggregateMetric<*>> = when (metric) {
      "steps" -> setOf(StepsRecord.COUNT_TOTAL)
      "heart_rate" -> setOf(HeartRateRecord.BPM_MIN, HeartRateRecord.BPM_AVG, HeartRateRecord.BPM_MAX)
      "distance_m" -> setOf(DistanceRecord.DISTANCE_TOTAL)
      "active_kcal" -> setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
      else -> throw IllegalArgumentException("unknown metric $metric")
    }
    val groups = client.aggregateGroupByDuration(
      AggregateGroupByDurationRequest(metrics, TimeRangeFilter.between(start, end), Duration.ofSeconds(bucketSec)),
    )
    return groups.mapNotNull { g ->
      val r = g.result
      val value: Double? = when (metric) {
        "steps" -> r[StepsRecord.COUNT_TOTAL]?.toDouble()
        "heart_rate" -> r[HeartRateRecord.BPM_AVG]?.toDouble()
        "distance_m" -> r[DistanceRecord.DISTANCE_TOTAL]?.inMeters
        else -> r[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories
      }
      if (value == null || value <= 0.0) return@mapNotNull null
      val out = mutableMapOf<String, Any?>("start" to g.startTime.toEpochMilli(), "value" to value)
      if (metric == "heart_rate") {
        out["min"] = r[HeartRateRecord.BPM_MIN]?.toDouble()
        out["max"] = r[HeartRateRecord.BPM_MAX]?.toDouble()
      }
      out
    }
  }

  private suspend fun <T : Record> readAll(type: KClass<T>, start: Instant, end: Instant): List<T> {
    val out = ArrayList<T>()
    var token: String? = null
    do {
      val page = client.readRecords(ReadRecordsRequest(type, TimeRangeFilter.between(start, end), pageToken = token))
      out.addAll(page.records)
      token = page.pageToken
    } while (token != null)
    return out
  }

  private suspend fun samples(metric: String, start: Instant, end: Instant): List<Map<String, Any?>> = when (metric) {
    "weight_kg" -> readAll(WeightRecord::class, start, end).map {
      mapOf("id" to it.metadata.id, "start" to it.time.toEpochMilli(), "value" to it.weight.inKilograms)
    }
    "resting_hr" -> readAll(RestingHeartRateRecord::class, start, end).map {
      mapOf("id" to it.metadata.id, "start" to it.time.toEpochMilli(), "value" to it.beatsPerMinute.toDouble())
    }
    "hrv_ms" -> readAll(HeartRateVariabilityRmssdRecord::class, start, end).map {
      mapOf("id" to it.metadata.id, "start" to it.time.toEpochMilli(), "value" to it.heartRateVariabilityMillis)
    }
    else -> throw IllegalArgumentException("unknown metric $metric")
  }

  private suspend fun workouts(start: Instant, end: Instant): List<Map<String, Any?>> =
    readAll(ExerciseSessionRecord::class, start, end).map { s ->
      // Energy, distance and heart rate over the session, from whatever recorded them (often the watch).
      val totals = try {
        client.aggregate(
          AggregateRequest(
            setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, DistanceRecord.DISTANCE_TOTAL, HeartRateRecord.BPM_AVG),
            TimeRangeFilter.between(s.startTime, s.endTime),
          ),
        )
      } catch (e: SecurityException) {
        null
      }
      mapOf(
        "id" to s.metadata.id,
        "start" to s.startTime.toEpochMilli(),
        "end" to s.endTime.toEpochMilli(),
        "type" to (ExerciseSessionRecord.EXERCISE_TYPE_INT_TO_STRING_MAP[s.exerciseType] ?: "other"),
        "title" to s.title,
        "sourcePackage" to s.metadata.dataOrigin.packageName,
        "kcal" to totals?.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)?.inKilocalories,
        "distanceM" to totals?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters,
        "avgHr" to totals?.get(HeartRateRecord.BPM_AVG)?.toDouble(),
      )
    }

  companion object {
    const val PROVIDER = "com.google.android.apps.healthdata"
    const val REQUEST = 7301
    const val TAG = "pd/health"
  }
}

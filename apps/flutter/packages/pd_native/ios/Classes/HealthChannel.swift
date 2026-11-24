import Flutter
import HealthKit
import UIKit

/// The `pd/health` channel on the iPhone: the same method names, arguments and result shapes as the Kotlin
/// `HealthChannel` (Health Connect), read from Apple Health.
///
/// Buckets come from `HKStatisticsCollectionQuery`, Apple Health's own combined values (one source per minute by
/// the user's priority, so a watch and the phone count once), never raw samples. Only non-zero buckets are returned.
final class HealthChannel: NSObject {
  private let channel: FlutterMethodChannel
  private let store = HKHealthStore()

  init(messenger: FlutterBinaryMessenger) {
    channel = FlutterMethodChannel(name: "pd/health", binaryMessenger: messenger)
    super.init()
    channel.setMethodCallHandler { [weak self] call, result in self?.handle(call, result) }
  }

  // MARK: types

  private static let quantity: [String: HKQuantityTypeIdentifier] = [
    "steps": .stepCount,
    "heart_rate": .heartRate,
    "distance_m": .distanceWalkingRunning,
    "active_kcal": .activeEnergyBurned,
    "weight_kg": .bodyMass,
    "resting_hr": .restingHeartRate,
    "hrv_ms": .heartRateVariabilitySDNN,
  ]

  /// Everything Hearth reads (the Dart side's `HealthPerms.ios`).
  private static var readTypes: Set<HKObjectType> {
    var types: Set<HKObjectType> = Set(quantity.values.map { HKQuantityType($0) })
    types.insert(HKObjectType.workoutType())
    return types
  }

  private static let identifiers: [String] = quantity.values.map { $0.rawValue } + ["HKWorkoutTypeIdentifier"]

  private static let bpm = HKUnit.count().unitDivided(by: .minute())

  // MARK: calls

  private func handle(_ call: FlutterMethodCall, _ result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    func at(_ key: String) -> Date { Date(timeIntervalSince1970: ((args[key] as? NSNumber)?.doubleValue ?? 0) / 1000) }
    switch call.method {
    case "status":
      result(HKHealthStore.isHealthDataAvailable() ? "installed" : "not_installed")
    case "granted":
      granted(result)
    case "requestPermissions":
      store.requestAuthorization(toShare: [], read: Self.readTypes) { _, error in
        if let error { return DispatchQueue.main.async { result(FlutterError(code: "health", message: error.localizedDescription, details: nil)) } }
        self.granted(result)
      }
    case "openSettings":
      // The Health app; its Sharing › Apps › Hearth page is where read access is changed.
      DispatchQueue.main.async {
        if let url = URL(string: "x-apple-health://") { UIApplication.shared.open(url) }
        result(nil)
      }
    case "appExpiresAt":
      result(Self.profileExpiry().map { NSNumber(value: Int64($0.timeIntervalSince1970)) })
    case "buckets":
      guard let metric = args["metric"] as? String, let sec = (args["bucketSec"] as? NSNumber)?.intValue else {
        return result(FlutterError(code: "health", message: "bad arguments", details: nil))
      }
      buckets(metric, at("startMs"), at("endMs"), sec, result)
    case "samples":
      guard let metric = args["metric"] as? String else { return result(FlutterError(code: "health", message: "bad arguments", details: nil)) }
      samples(metric, at("startMs"), at("endMs"), result)
    case "workouts":
      workouts(at("startMs"), at("endMs"), result)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  /// HealthKit never says whether reading was allowed. Once the sheet has been shown every type counts as granted:
  /// a type that was refused just reads as empty.
  private func granted(_ result: @escaping FlutterResult) {
    store.getRequestStatusForAuthorization(toShare: [], read: Self.readTypes) { status, _ in
      DispatchQueue.main.async { result(status == .unnecessary ? Self.identifiers : []) }
    }
  }

  private func fail(_ result: @escaping FlutterResult, _ error: Error) {
    let ns = error as NSError
    // The phone is locked and Health's store is protected: try again next run.
    let code = ns.domain == HKErrorDomain && ns.code == HKError.errorDatabaseInaccessible.rawValue ? "locked" : "health"
    DispatchQueue.main.async { result(FlutterError(code: code, message: error.localizedDescription, details: nil)) }
  }

  private func buckets(_ metric: String, _ start: Date, _ end: Date, _ bucketSec: Int, _ result: @escaping FlutterResult) {
    guard let id = Self.quantity[metric], ["steps", "heart_rate", "distance_m", "active_kcal"].contains(metric) else {
      return result(FlutterError(code: "health", message: "unknown metric \(metric)", details: nil))
    }
    let hr = metric == "heart_rate"
    let options: HKStatisticsOptions = hr ? [.discreteAverage, .discreteMin, .discreteMax] : .cumulativeSum
    let unit: HKUnit = switch metric {
    case "steps": .count()
    case "heart_rate": Self.bpm
    case "distance_m": .meter()
    default: .kilocalorie()
    }
    var interval = DateComponents()
    if bucketSec % 3600 == 0 { interval.hour = bucketSec / 3600 } else { interval.minute = max(1, bucketSec / 60) }
    let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
    let q = HKStatisticsCollectionQuery(quantityType: HKQuantityType(id), quantitySamplePredicate: predicate, options: options,
                                        anchorDate: start, intervalComponents: interval)
    q.initialResultsHandler = { _, collection, error in
      if let error {
        // No data at all for this type reads as "no data", not as a failure.
        if (error as NSError).code == HKError.errorNoData.rawValue { return DispatchQueue.main.async { result([]) } }
        return self.fail(result, error)
      }
      var out: [[String: Any]] = []
      collection?.enumerateStatistics(from: start, to: end) { s, _ in
        // The bucket starting at `end` belongs to the next call (as Health Connect's end-exclusive ranges).
        guard s.startDate >= start, s.startDate < end else { return }
        let ms = Int64(s.startDate.timeIntervalSince1970 * 1000)
        if hr {
          guard let avg = s.averageQuantity()?.doubleValue(for: unit), avg > 0 else { return }
          out.append(["start": ms, "value": avg, "min": s.minimumQuantity()?.doubleValue(for: unit) as Any, "max": s.maximumQuantity()?.doubleValue(for: unit) as Any])
        } else {
          guard let v = s.sumQuantity()?.doubleValue(for: unit), v > 0 else { return }
          out.append(["start": ms, "value": v])
        }
      }
      DispatchQueue.main.async { result(out) }
    }
    store.execute(q)
  }

  private func samples(_ metric: String, _ start: Date, _ end: Date, _ result: @escaping FlutterResult) {
    guard let id = Self.quantity[metric], ["weight_kg", "resting_hr", "hrv_ms"].contains(metric) else {
      return result(FlutterError(code: "health", message: "unknown metric \(metric)", details: nil))
    }
    let unit: HKUnit = switch metric {
    case "weight_kg": .gramUnit(with: .kilo)
    case "resting_hr": Self.bpm
    default: .secondUnit(with: .milli)
    }
    let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
    let q = HKSampleQuery(sampleType: HKQuantityType(id), predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, error in
      if let error { return self.fail(result, error) }
      let out: [[String: Any]] = (samples as? [HKQuantitySample] ?? []).map {
        ["id": $0.uuid.uuidString, "start": Int64($0.startDate.timeIntervalSince1970 * 1000), "value": $0.quantity.doubleValue(for: unit)]
      }
      DispatchQueue.main.async { result(out) }
    }
    store.execute(q)
  }

  private func workouts(_ start: Date, _ end: Date, _ result: @escaping FlutterResult) {
    let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
    let q = HKSampleQuery(sampleType: .workoutType(), predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, error in
      if let error { return self.fail(result, error) }
      let out: [[String: Any]] = (samples as? [HKWorkout] ?? []).map { w in
        // Energy, distance and heart rate over the workout, from whatever recorded them (often the watch).
        let kcal = w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        let dist = w.statistics(for: HKQuantityType(.distanceWalkingRunning))?.sumQuantity()?.doubleValue(for: .meter())
        let hr = w.statistics(for: HKQuantityType(.heartRate))?.averageQuantity()?.doubleValue(for: Self.bpm)
        var m: [String: Any] = [
          "id": w.uuid.uuidString,
          "start": Int64(w.startDate.timeIntervalSince1970 * 1000),
          "end": Int64(w.endDate.timeIntervalSince1970 * 1000),
          "type": Self.typeName(w.workoutActivityType),
          "sourcePackage": w.sourceRevision.source.bundleIdentifier,
        ]
        if let title = w.metadata?[HKMetadataKeyWorkoutBrandName] as? String { m["title"] = title }
        if let kcal { m["kcal"] = kcal }
        if let dist, dist > 0 { m["distanceM"] = dist }
        if let hr { m["avgHr"] = hr }
        return m
      }
      DispatchQueue.main.async { result(out) }
    }
    store.execute(q)
  }

  /// Health Connect's names where one matches, so both phones' workouts read the same on the dashboard.
  private static func typeName(_ t: HKWorkoutActivityType) -> String {
    switch t {
    case .running: "running"
    case .walking: "walking"
    case .cycling: "biking"
    case .hiking: "hiking"
    case .swimming: "swimming_pool"
    case .yoga: "yoga"
    case .traditionalStrengthTraining: "strength_training"
    case .functionalStrengthTraining: "strength_training"
    case .highIntensityIntervalTraining: "high_intensity_interval_training"
    case .elliptical: "elliptical"
    case .rowing: "rowing_machine"
    case .stairClimbing: "stair_climbing"
    case .dance: "dancing"
    case .pilates: "pilates"
    case .soccer: "soccer"
    case .basketball: "basketball"
    case .tennis: "tennis"
    case .mixedCardio: "other_workout"
    case .coreTraining: "calisthenics"
    case .flexibility: "stretching"
    default: "other_workout"
    }
  }

  /// When this install's provisioning profile ends: the free Apple account signs for 7 days. Read from the
  /// `embedded.mobileprovision` inside the app (a signed plist; the XML sits in the middle of it).
  static func profileExpiry() -> Date? {
    guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
          let data = try? Data(contentsOf: url),
          let text = String(data: data, encoding: .isoLatin1),
          let from = text.range(of: "<?xml"), let to = text.range(of: "</plist>"),
          let xml = String(text[from.lowerBound..<to.upperBound]).data(using: .isoLatin1),
          let plist = try? PropertyListSerialization.propertyList(from: xml, format: nil) as? [String: Any]
    else { return nil }
    return plist["ExpirationDate"] as? Date
  }
}

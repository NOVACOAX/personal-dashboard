import 'package:flutter/services.dart';

import '../../app/platform.dart';

/// Health Connect read permissions the app asks for (Android permission names).
abstract final class HealthPerm {
  static const _p = 'android.permission.health.';
  static const metric = {
    'steps': '${_p}READ_STEPS',
    'heart_rate': '${_p}READ_HEART_RATE',
    'distance_m': '${_p}READ_DISTANCE',
    'active_kcal': '${_p}READ_ACTIVE_CALORIES_BURNED',
    'weight_kg': '${_p}READ_WEIGHT',
    'resting_hr': '${_p}READ_RESTING_HEART_RATE',
    'hrv_ms': '${_p}READ_HEART_RATE_VARIABILITY',
  };
  static const workouts = '${_p}READ_EXERCISE';

  /// Read older than 30 days before access was first granted.
  static const history = '${_p}READ_HEALTH_DATA_HISTORY';

  /// Read from the hourly background job.
  static const background = '${_p}READ_HEALTH_DATA_IN_BACKGROUND';

  static List<String> get all => [...metric.values, workouts, history, background];
}

/// The read permissions of one platform, in the same shape: Health Connect's permission names on Android, HealthKit
/// type identifiers on the iPhone (which has no history limit and no separate background permission).
class HealthPerms {
  const HealthPerms({required this.metric, required this.workouts, this.history, this.background});
  final Map<String, String> metric;
  final String workouts;
  final String? history, background;

  List<String> get all => [...metric.values, workouts, ?history, ?background];

  static const android = HealthPerms(metric: HealthPerm.metric, workouts: HealthPerm.workouts, history: HealthPerm.history, background: HealthPerm.background);
  static const ios = HealthPerms(
    metric: {
      'steps': 'HKQuantityTypeIdentifierStepCount',
      'heart_rate': 'HKQuantityTypeIdentifierHeartRate',
      'distance_m': 'HKQuantityTypeIdentifierDistanceWalkingRunning',
      'active_kcal': 'HKQuantityTypeIdentifierActiveEnergyBurned',
      'weight_kg': 'HKQuantityTypeIdentifierBodyMass',
      'resting_hr': 'HKQuantityTypeIdentifierRestingHeartRate',
      'hrv_ms': 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
    },
    workouts: 'HKWorkoutTypeIdentifier',
  );

  static HealthPerms of(AppPlatform p) => p.isIos ? ios : android;
}

class HealthBucket {
  const HealthBucket({required this.start, required this.value, this.min, this.max});
  final DateTime start;
  final double value;
  final double? min, max;
}

class HealthSample {
  const HealthSample({required this.id, required this.start, this.end, required this.value});
  final String id;
  final DateTime start;
  final DateTime? end;
  final double value;
}

class HealthWorkout {
  const HealthWorkout({
    required this.id,
    required this.start,
    required this.end,
    required this.type,
    this.title,
    required this.sourcePackage,
    this.kcal,
    this.distanceM,
    this.avgHr,
  });
  final String id;
  final DateTime start, end;
  final String type;
  final String? title;
  final String sourcePackage;
  final double? kcal, distanceM, avgHr;
}

/// Health Connect's read quota ran out; try again next run.
class HealthQuotaException implements Exception {}

/// Apple Health's store can't be read while the phone is locked (a background run); try again next run.
class HealthLockedException implements Exception {}

/// What the health collector needs from Health Connect or Apple Health (fakeable in tests).
abstract class HealthSource {
  /// 'installed', 'not_installed' or 'update_needed' (on the iPhone: 'installed' or 'not_installed' when HealthKit
  /// isn't available).
  Future<String> status();

  /// The iPhone app's provisioning profile end (epoch seconds), read from `embedded.mobileprovision`; null on Android.
  Future<int?> appExpiresAt();
  Future<Set<String>> requestPermissions();
  Future<Set<String>> granted();

  /// Health Connect's own settings (where "Access past data" lives); on the iPhone, the Health app.
  ///
  /// On the iPhone [granted] is every type once the Health sheet was shown (HealthKit never says what was allowed).
  Future<void> openSettings();

  /// Health Connect's own combined totals per bucket (watch + phone already deduped); empty buckets left out.
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec);
  Future<List<HealthSample>> samples(String metric, DateTime start, DateTime end);
  Future<List<HealthWorkout>> workouts(DateTime start, DateTime end);
}

/// The `pd/health` method channel (Kotlin `HealthChannel` and Swift `HealthChannel`, in the `pd_native` plugin).
class HealthChannel implements HealthSource {
  const HealthChannel({this.platform});

  /// Defaults to the phone this runs on.
  final AppPlatform? platform;
  HealthPerms get _perms => HealthPerms.of(platform ?? hostPlatform);
  static const _c = MethodChannel('pd/health');

  static DateTime _t(Object? ms) => DateTime.fromMillisecondsSinceEpoch((ms! as num).toInt(), isUtc: true);
  static double? _d(Object? v) => (v as num?)?.toDouble();

  Future<T?> _call<T>(String method, [Map<String, Object?>? args]) async {
    try {
      return await _c.invokeMethod<T>(method, args);
    } on PlatformException catch (e) {
      if (e.code == 'quota') throw HealthQuotaException();
      if (e.code == 'locked') throw HealthLockedException();
      rethrow;
    }
  }

  @override
  Future<String> status() async => (await _call<String>('status')) ?? 'not_installed';

  @override
  Future<Set<String>> requestPermissions() async => ((await _call<List<Object?>>('requestPermissions', {'permissions': _perms.all})) ?? []).cast<String>().toSet();

  @override
  Future<int?> appExpiresAt() async => (platform ?? hostPlatform).isIos ? (await _call<num>('appExpiresAt'))?.toInt() : null;

  @override
  Future<Set<String>> granted() async => ((await _call<List<Object?>>('granted')) ?? []).cast<String>().toSet();

  @override
  Future<void> openSettings() => _call<void>('openSettings');

  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async {
    final raw = await _call<List<Object?>>('buckets', {'metric': metric, 'startMs': start.millisecondsSinceEpoch, 'endMs': end.millisecondsSinceEpoch, 'bucketSec': bucketSec});
    return [
      for (final m in (raw ?? []).cast<Map<Object?, Object?>>())
        HealthBucket(start: _t(m['start']), value: _d(m['value'])!, min: _d(m['min']), max: _d(m['max'])),
    ];
  }

  @override
  Future<List<HealthSample>> samples(String metric, DateTime start, DateTime end) async {
    final raw = await _call<List<Object?>>('samples', {'metric': metric, 'startMs': start.millisecondsSinceEpoch, 'endMs': end.millisecondsSinceEpoch});
    return [
      for (final m in (raw ?? []).cast<Map<Object?, Object?>>())
        HealthSample(id: m['id']! as String, start: _t(m['start']), end: m['end'] == null ? null : _t(m['end']), value: _d(m['value'])!),
    ];
  }

  @override
  Future<List<HealthWorkout>> workouts(DateTime start, DateTime end) async {
    final raw = await _call<List<Object?>>('workouts', {'startMs': start.millisecondsSinceEpoch, 'endMs': end.millisecondsSinceEpoch});
    return [
      for (final m in (raw ?? []).cast<Map<Object?, Object?>>())
        HealthWorkout(
          id: m['id']! as String,
          start: _t(m['start']),
          end: _t(m['end']),
          type: m['type']! as String,
          title: m['title'] as String?,
          sourcePackage: (m['sourcePackage'] as String?) ?? '',
          kcal: _d(m['kcal']),
          distanceM: _d(m['distanceM']),
          avgHr: _d(m['avgHr']),
        ),
    ];
  }
}

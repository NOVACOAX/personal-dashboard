import 'dart:convert';

import 'package:flutter/material.dart' show DateTimeRange;
import 'package:flutter/services.dart' show PlatformException;

import '../../app/platform.dart';
import '../../core/api.dart';
import '../../core/config.dart';
import '../../core/kv.dart';
import '../collector.dart';
import 'backfill_cursor.dart';
import 'health_channel.dart';

/// Health Connect: per-minute steps and heart rate, per-hour distance and active energy (Health Connect's own
/// combined totals, never raw records), weight / resting HR / HRV samples and workouts. Each run sends the last
/// 3 days, then one older chunk of history (spec §7.3, §7.6). Posts to `/api/ingest/health`.
class HealthCollector implements Collector {
  HealthCollector(this.health, this.kv, {required this.appVersion, this.background = false, this.platform = AppPlatform.android});

  /// Android reads Health Connect; the iPhone reads Apple Health (no 30-day limit, no background permission).
  final AppPlatform platform;
  HealthPerms get _perms => HealthPerms.of(platform);
  String get _src => platform.isIos ? 'Apple Health' : 'Health Connect';

  final HealthSource health;
  final KeyValueStore kv;
  final String appVersion;

  /// Running in the hourly background job (needs Health Connect's background-read permission).
  final bool background;

  static const cursorKey = 'health.cursor';
  static const maxBucketsPerRequest = 20000;
  static const _bucketSec = {'steps': 60, 'heart_rate': 60, 'distance_m': 3600, 'active_kcal': 3600};
  static const _samples = ['weight_kg', 'resting_hr', 'hrv_ms'];
  static const _names = {
    'steps': 'steps',
    'heart_rate': 'heart rate',
    'distance_m': 'distance',
    'active_kcal': 'active energy',
    'weight_kg': 'weight',
    'resting_hr': 'resting heart rate',
    'hrv_ms': 'heart rate variability',
  };

  @override
  String get key => 'health';
  @override
  String get label => _src;

  @override
  Future<CollectResult> run(Api api, Config config, {DateTime? now}) async {
    final state = await health.status();
    if (state == 'not_installed') return const CollectResult(ok: false, problem: "Health Connect isn't installed", action: 'health_install');
    if (state == 'update_needed') return const CollectResult(ok: false, problem: 'Health Connect needs an update', action: 'health_install');
    final perms = _perms;
    final granted = await health.granted();
    final metrics = perms.metric.keys.where((m) => granted.contains(perms.metric[m])).toList();
    final canWorkouts = granted.contains(perms.workouts);
    if (metrics.isEmpty && !canWorkouts) return CollectResult(ok: false, problem: '$_src access is off', action: 'health_permissions');
    if (background && perms.background != null && !granted.contains(perms.background)) {
      return const CollectResult(ok: false, problem: 'Health Connect only syncs while the app is open', action: 'health_permissions');
    }
    final expiresAt = platform.isIos ? await health.appExpiresAt() : null;

    final at = (now ?? DateTime.now()).toUtc();
    final cursor = await _cursor();
    // Without the history permission Health Connect reads back only 30 days before access was first granted.
    // Apple Health keeps everything and has no such permission.
    final history = perms.history == null || granted.contains(perms.history);
    if (!history) cursor.historyLimit ??= DateTime.utc(at.year, at.month, at.day).subtract(const Duration(days: 30));
    if (history && cursor.historyLimit != null) {
      // "Access past data" was allowed after the backfill stopped at the 30-day limit: carry on from there.
      cursor.historyLimit = null;
      cursor.done = false;
      cursor.emptyDays = 0;
    }

    var steps = 0, hr = 0, samples = 0, workouts = 0;
    final refused = <String, String>{};
    try {
      final chunks = cursor.nextChunks(at);
      for (final (i, chunk) in chunks.indexed) {
        final payload = await _read(chunk, metrics, canWorkouts);
        refused.addAll(payload.refused);
        // Health Connect refused every read: nothing to send, and the backfill stays where it is.
        if (payload.okReads == 0 && payload.refused.isNotEmpty) {
          return CollectResult(ok: false, problem: '$_src refused to read: ${payload.refused.values.first}');
        }
        for (final body in _split(payload, config, expiresAt)) {
          await api.post('/api/ingest/health', body);
        }
        final buckets = payload.buckets;
        steps += buckets.where((b) => b['metric'] == 'steps').length;
        hr += buckets.where((b) => b['metric'] == 'heart_rate').length;
        samples += payload.samples.length;
        workouts += payload.workouts.length;
        if (i == 0) {
          cursor.recentDoneUntil = at;
        } else {
          cursor.advance(chunk, empty: buckets.isEmpty && payload.samples.isEmpty && payload.workouts.isEmpty);
        }
        await kv.set(cursorKey, jsonEncode(cursor.toJson()));
      }
    } on HealthQuotaException {
      return CollectResult(ok: false, problem: "$_src's read limit was reached — continuing next hour");
    } on HealthLockedException {
      return CollectResult(ok: false, problem: '$_src is locked until the phone is unlocked — continuing next hour');
    } on ApiException catch (e) {
      return CollectResult(ok: false, problem: 'The dashboard refused the upload (${e.status}): ${e.message}');
    } on ApiUnreachable {
      return const CollectResult(ok: false, problem: "Couldn't reach the dashboard — will try again next hour");
    }
    // A read Health Connect refused before and allows now: its history was skipped while the backfill moved on, so
    // start the backfill over (re-sent buckets overwrite, so nothing doubles).
    final before = await _refusedBefore();
    final attempted = {...metrics.map((m) => _names[m]!), if (canWorkouts) 'workouts'};
    if (before.any((n) => attempted.contains(n) && !refused.containsKey(n))) {
      cursor
        ..oldestDone = null
        ..done = false
        ..emptyDays = 0;
    }
    await kv.set(_refusedKey, jsonEncode(refused.keys.toList()));
    await kv.set(cursorKey, jsonEncode(cursor.toJson()));

    final denied = [
      ...perms.metric.keys.where((m) => !metrics.contains(m)).map((m) => _names[m]!),
      if (!canWorkouts) 'workouts',
    ];
    final parts = [
      plural(steps, 'step minute'),
      plural(hr, 'heart-rate minute'),
      if (samples > 0) plural(samples, 'reading'),
      plural(workouts, 'workout'),
    ];
    final problems = [
      if (denied.isNotEmpty) 'Not allowed in $_src: ${denied.join(', ')}',
      if (refused.isNotEmpty) "$_src wouldn't read ${refused.keys.join(', ')}: ${refused.values.first}",
    ];
    return CollectResult(
      ok: true,
      summary: 'Sent ${parts.join(', ')}',
      problem: problems.isEmpty ? null : problems.join('. '),
      action: denied.isEmpty ? null : 'health_permissions',
    );
  }

  static const _refusedKey = 'health.refused';

  Future<Set<String>> _refusedBefore() async {
    final raw = await kv.get(_refusedKey);
    return raw == null ? <String>{} : (jsonDecode(raw) as List).cast<String>().toSet();
  }

  Future<BackfillCursor> _cursor() async {
    final raw = await kv.get(cursorKey);
    return raw == null ? BackfillCursor() : BackfillCursor.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  /// Reads one chunk, one day at a time per metric (Health Connect's read quota counts calls; a day of minutes is
  /// one call).
  Future<_Payload> _read(DateTimeRange chunk, List<String> metrics, bool canWorkouts) async {
    final p = _Payload();
    final days = _days(chunk);

    /// One read; a refusal (Health Connect's SecurityException) is noted for that metric and the rest go on.
    Future<List<T>> read<T>(String name, Future<List<T>> Function() call) async {
      if (p.refused.containsKey(name)) return const [];
      try {
        final out = await call();
        p.okReads++;
        return out;
      } on PlatformException catch (e) {
        p.refused[name] = e.message ?? e.code;
        return const [];
      }
    }

    for (final m in metrics.where(_bucketSec.containsKey)) {
      for (final d in days) {
        for (final b in await read(_names[m]!, () => health.buckets(m, d.start, d.end, _bucketSec[m]!))) {
          p.buckets.add({
            'metric': m,
            'start': b.start.millisecondsSinceEpoch ~/ 1000,
            'bucketSec': _bucketSec[m],
            'value': b.value,
            if (b.min != null) 'min': b.min,
            if (b.max != null) 'max': b.max,
          });
        }
      }
    }
    for (final m in metrics.where(_samples.contains)) {
      for (final s in await read(_names[m]!, () => health.samples(m, chunk.start, chunk.end))) {
        p.samples.add({
          'id': s.id,
          'metric': m,
          'start': s.start.millisecondsSinceEpoch ~/ 1000,
          if (s.end != null) 'end': s.end!.millisecondsSinceEpoch ~/ 1000,
          'value': s.value,
        });
      }
    }
    if (canWorkouts) {
      for (final w in await read('workouts', () => health.workouts(chunk.start, chunk.end))) {
        p.workouts.add({
          'id': w.id,
          'start': w.start.millisecondsSinceEpoch ~/ 1000,
          'end': w.end.millisecondsSinceEpoch ~/ 1000,
          'type': w.type,
          if (w.title != null) 'title': w.title,
          'sourcePackage': w.sourcePackage,
          if (w.kcal != null) 'kcal': w.kcal,
          if (w.distanceM != null) 'distanceM': w.distanceM,
          if (w.avgHr != null) 'avgHr': w.avgHr,
        });
      }
    }
    return p;
  }

  /// The chunk cut into days (newest first), the last one ending at the chunk's end.
  static List<DateTimeRange> _days(DateTimeRange chunk) {
    final out = <DateTimeRange>[];
    var end = chunk.end;
    while (end.isAfter(chunk.start)) {
      final dayStart = end.isUtc ? DateTime.utc(end.year, end.month, end.day) : DateTime(end.year, end.month, end.day);
      var start = dayStart == end ? end.subtract(const Duration(days: 1)) : dayStart;
      if (start.isBefore(chunk.start)) start = chunk.start;
      out.add(DateTimeRange(start: start, end: end));
      end = start;
    }
    return out;
  }

  /// One request, or several when the buckets would make it too big (samples and workouts ride in the first).
  List<Map<String, dynamic>> _split(_Payload p, Config config, int? expiresAt) {
    Map<String, dynamic> body(List<Map<String, dynamic>> buckets, {bool first = false}) => {
          'appVersion': appVersion,
          'sentAt': DateTime.now().toUtc().millisecondsSinceEpoch ~/ 1000,
          'device': {'id': config.installId, 'name': config.deviceName, 'platform': platform.name, 'appExpiresAt': ?expiresAt},
          'buckets': buckets,
          'samples': first ? p.samples : const <Map<String, dynamic>>[],
          'workouts': first ? p.workouts : const <Map<String, dynamic>>[],
        };
    if (p.buckets.length <= maxBucketsPerRequest) return [body(p.buckets, first: true)];
    return [
      for (var i = 0; i < p.buckets.length; i += maxBucketsPerRequest)
        body(p.buckets.sublist(i, (i + maxBucketsPerRequest).clamp(0, p.buckets.length)), first: i == 0),
    ];
  }
}

class _Payload {
  var okReads = 0;

  /// Reads Health Connect refused, by name, with its message.
  final refused = <String, String>{};
  final buckets = <Map<String, dynamic>>[];
  final samples = <Map<String, dynamic>>[];
  final workouts = <Map<String, dynamic>>[];
}

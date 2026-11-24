import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/collectors/health/backfill_cursor.dart';
import 'package:personal_dashboard/collectors/health/health_channel.dart';
import 'package:personal_dashboard/collectors/health/health_collector.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';

final now = DateTime.utc(2026, 11, 22, 10);

class FakeHealth implements HealthSource {
  FakeHealth({this.state = 'installed', Set<String>? granted, this.quotaAfter}) : grantedSet = granted ?? HealthPerm.all.toSet();
  String state;
  Set<String> grantedSet;
  int calls = 0;
  int? quotaAfter;
  final asked = <String>[];

  void _count() {
    calls++;
    if (quotaAfter != null && calls > quotaAfter!) throw HealthQuotaException();
  }

  @override
  Future<String> status() async => state;
  @override
  Future<Set<String>> requestPermissions() async => grantedSet;
  @override
  Future<Set<String>> granted() async => grantedSet;
  @override
  Future<void> openSettings() async {}
  int? expiresAt;
  @override
  Future<int?> appExpiresAt() async => expiresAt;
  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async {
    _count();
    asked.add('$metric ${start.toIso8601String()} ${end.toIso8601String()} $bucketSec');
    // Data only in the last 3 days.
    if (start.isBefore(now.subtract(const Duration(days: 3)))) return [];
    return [HealthBucket(start: start, value: metric == 'heart_rate' ? 70 : 10, min: metric == 'heart_rate' ? 60 : null, max: metric == 'heart_rate' ? 90 : null)];
  }

  @override
  Future<List<HealthSample>> samples(String metric, DateTime start, DateTime end) async {
    _count();
    return metric == 'weight_kg' && !start.isBefore(now.subtract(const Duration(days: 3))) ? [HealthSample(id: 'w1', start: start, value: 71.2)] : [];
  }

  @override
  Future<List<HealthWorkout>> workouts(DateTime start, DateTime end) async {
    _count();
    return [];
  }
}

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');

({Api api, List<Map<String, dynamic>> bodies}) recordingApi({int status = 200}) {
  final bodies = <Map<String, dynamic>>[];
  final api = Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient((r) async {
    bodies.add(jsonDecode(r.body) as Map<String, dynamic>);
    return http.Response('{"ok":true}', status);
  }));
  return (api: api, bodies: bodies);
}

Future<BackfillCursor> cursorOf(KeyValueStore kv) async => BackfillCursor.fromJson(jsonDecode((await kv.get(HealthCollector.cursorKey))!) as Map<String, dynamic>);

void main() {
  test('one request per chunk in the ingest shape: steps and heart rate per minute, distance and energy per hour', () async {
    final r = recordingApi();
    final res = await HealthCollector(FakeHealth(), MemoryKv(), appVersion: '1.0.0').run(r.api, config, now: now);
    expect(res.ok, isTrue);
    expect(r.bodies, hasLength(2));
    final recent = r.bodies.first;
    expect(recent['appVersion'], '1.0.0');
    expect(recent['device'], {'id': 'install-1', 'name': 'android', 'platform': 'android'});
    final sizes = {for (final b in recent['buckets'] as List) (b as Map)['metric']: b['bucketSec']};
    expect(sizes, {'steps': 60, 'heart_rate': 60, 'distance_m': 3600, 'active_kcal': 3600});
    final hr = (recent['buckets'] as List).firstWhere((b) => (b as Map)['metric'] == 'heart_rate') as Map;
    expect(hr, containsPair('min', 60));
    expect(hr, containsPair('max', 90));
    expect(hr['start'], isA<int>());
    expect((recent['samples'] as List).first, containsPair('metric', 'weight_kg'));
    expect(r.bodies[1]['buckets'], isEmpty);
  });

  test('reads one day at a time per metric', () async {
    final h = FakeHealth();
    await HealthCollector(h, MemoryKv(), appVersion: '1').run(recordingApi().api, config, now: now);
    final steps = h.asked.where((a) => a.startsWith('steps ')).toList();
    // 3 recent days (today partial) + 30 older days.
    expect(steps, hasLength(33));
    expect(steps.first, 'steps 2026-11-22T00:00:00.000Z 2026-11-22T10:00:00.000Z 60');
  });

  test('the cursor advances only after the dashboard took the chunk', () async {
    final kv = MemoryKv();
    final c = HealthCollector(FakeHealth(), kv, appVersion: '1');
    expect((await c.run(recordingApi(status: 500).api, config, now: now)).ok, isFalse);
    expect(await kv.get(HealthCollector.cursorKey), anyOf(isNull, contains('"oldestDone":null')));
    await c.run(recordingApi().api, config, now: now);
    expect((await cursorOf(kv)).oldestDone, DateTime.utc(2026, 10, 21));
  });

  test('stops backfilling after 60 empty days', () async {
    final kv = MemoryKv();
    final c = HealthCollector(FakeHealth(), kv, appVersion: '1');
    await c.run(recordingApi().api, config, now: now);
    await c.run(recordingApi().api, config, now: now);
    expect((await cursorOf(kv)).done, isTrue);
    final r = recordingApi();
    await c.run(r.api, config, now: now);
    expect(r.bodies, hasLength(1));
  });

  test('without the history permission the backfill stops 30 days before the first run', () async {
    final kv = MemoryKv();
    final granted = HealthPerm.all.toSet()..remove(HealthPerm.history);
    await HealthCollector(FakeHealth(granted: granted), kv, appVersion: '1').run(recordingApi().api, config, now: now);
    final cur = await cursorOf(kv);
    expect(cur.historyLimit, DateTime.utc(2026, 10, 23));
    expect(cur.done, isTrue);
  });

  test('a denied metric is skipped and named in the problem', () async {
    final granted = HealthPerm.all.toSet()..remove(HealthPerm.metric['heart_rate']);
    final h = FakeHealth(granted: granted);
    final r = recordingApi();
    final res = await HealthCollector(h, MemoryKv(), appVersion: '1').run(r.api, config, now: now);
    expect(res.ok, isTrue);
    expect(res.problem, 'Not allowed in Health Connect: heart rate');
    expect(h.asked.where((a) => a.startsWith('heart_rate')), isEmpty);
    expect((r.bodies.first['buckets'] as List).where((b) => (b as Map)['metric'] == 'heart_rate'), isEmpty);
  });

  test('Health Connect not installed', () async {
    final res = await HealthCollector(FakeHealth(state: 'not_installed'), MemoryKv(), appVersion: '1').run(recordingApi().api, config, now: now);
    expect(res.ok, isFalse);
    expect(res.problem, "Health Connect isn't installed");
  });

  test('nothing allowed → a clear problem and no upload', () async {
    final r = recordingApi();
    final res = await HealthCollector(FakeHealth(granted: {}), MemoryKv(), appVersion: '1').run(r.api, config, now: now);
    expect(res.ok, isFalse);
    expect(res.problem, 'Health Connect access is off');
    expect(r.bodies, isEmpty);
  });

  test('in the background without the background permission it waits for the app to open', () async {
    final granted = HealthPerm.all.toSet()..remove(HealthPerm.background);
    final r = recordingApi();
    final res = await HealthCollector(FakeHealth(granted: granted), MemoryKv(), appVersion: '1', background: true).run(r.api, config, now: now);
    expect(res.ok, isFalse);
    expect(res.problem, 'Health Connect only syncs while the app is open');
    expect(r.bodies, isEmpty);
  });

  test('a read-quota error stops the run without moving the cursor', () async {
    final kv = MemoryKv();
    final r = recordingApi();
    final res = await HealthCollector(FakeHealth(quotaAfter: 5), kv, appVersion: '1').run(r.api, config, now: now);
    expect(res.ok, isFalse);
    expect(res.problem, "Health Connect's read limit was reached — continuing next hour");
    expect(r.bodies, isEmpty);
    expect(await kv.get(HealthCollector.cursorKey), anyOf(isNull, contains('"oldestDone":null')));
  });

  test('a big chunk is split so no request carries more than 20,000 buckets', () async {
    final r = recordingApi();
    final h = _ManyBuckets();
    await HealthCollector(h, MemoryKv(), appVersion: '1').run(r.api, config, now: now);
    expect(r.bodies.every((b) => (b['buckets'] as List).length <= HealthCollector.maxBucketsPerRequest), isTrue);
    expect(r.bodies.fold<int>(0, (n, b) => n + (b['buckets'] as List).length), h.total);
  });
  test('allowing past data later restarts a backfill that stopped at the 30-day limit', () async {
    final kv = MemoryKv();
    final h = FakeHealth(granted: HealthPerm.all.toSet()..remove(HealthPerm.history));
    final c = HealthCollector(h, kv, appVersion: '1');
    await c.run(recordingApi().api, config, now: now);
    expect((await cursorOf(kv)).done, isTrue);
    h.grantedSet = HealthPerm.all.toSet();
    final r = recordingApi();
    await c.run(r.api, config, now: now.add(const Duration(hours: 1)));
    expect(r.bodies, hasLength(2));
    final cur = await cursorOf(kv);
    expect(cur.historyLimit, isNull);
    expect(cur.oldestDone, DateTime.utc(2026, 9, 23));
  });

  test('after days without an upload, the recent window reaches back to the last one that went through', () async {
    final kv = MemoryKv();
    final c = HealthCollector(FakeHealth(), kv, appVersion: '1');
    await c.run(recordingApi().api, config, now: now);
    // Five days unreachable, then back.
    final h = FakeHealth();
    final later = now.add(const Duration(days: 5));
    await HealthCollector(h, kv, appVersion: '1').run(recordingApi().api, config, now: later);
    final steps = h.asked.where((a) => a.startsWith('steps ')).toList();
    expect(steps.any((a) => a.startsWith('steps 2026-11-22T00:00:00.000Z')), isTrue, reason: steps.take(8).join('\n'));
  });
  test('a read Health Connect refuses is named, and the other metrics still go', () async {
    final h = _Refusing({'heart_rate'});
    final r = recordingApi();
    final res = await HealthCollector(h, MemoryKv(), appVersion: '1').run(r.api, config, now: now);
    expect(res.ok, isTrue);
    expect(res.problem, contains("Health Connect wouldn't read heart rate"));
    expect((r.bodies.first['buckets'] as List).where((b) => (b as Map)['metric'] == 'steps'), isNotEmpty);
  });

  test('when every read is refused the run fails with Health Connect\'s reason', () async {
    final h = _Refusing({...HealthPerm.metric.keys, 'workouts'});
    final r = recordingApi();
    final res = await HealthCollector(h, MemoryKv(), appVersion: '1').run(r.api, config, now: now);
    expect(res.ok, isFalse);
    expect(res.problem, contains('Permission denial'));
    expect(r.bodies, isEmpty);
  });
  test('once Health Connect stops refusing a read, the backfill starts over so that history is fetched too', () async {
    final kv = MemoryKv();
    await HealthCollector(_Refusing({'weight_kg'}), kv, appVersion: '1').run(recordingApi().api, config, now: now);
    await HealthCollector(_Refusing({'weight_kg'}), kv, appVersion: '1').run(recordingApi().api, config, now: now.add(const Duration(hours: 1)));
    expect((await cursorOf(kv)).oldestDone, isNotNull);
    await HealthCollector(FakeHealth(), kv, appVersion: '1').run(recordingApi().api, config, now: now.add(const Duration(hours: 2)));
    final cur = await cursorOf(kv);
    expect(cur.oldestDone, isNull);
    expect(cur.done, isFalse);
  });

  group('Apple Health (iPhone)', () {
    const iosConfig = Config(urls: [], token: 'pd_x', deviceName: 'iphone', installId: 'install-1');
    FakeHealth ios({int? expires}) => FakeHealth(granted: HealthPerms.ios.all.toSet())..expiresAt = expires;

    test('an iOS chunk has the same shape as Android, says ios and carries the app expiry', () async {
      final r = recordingApi();
      final res = await HealthCollector(ios(expires: 1796031900), MemoryKv(), appVersion: '1.2.0', platform: AppPlatform.ios).run(r.api, iosConfig, now: now);
      expect(res.ok, isTrue);
      final recent = r.bodies.first;
      expect(recent['device'], {'id': 'install-1', 'name': 'iphone', 'platform': 'ios', 'appExpiresAt': 1796031900});
      final sizes = {for (final b in recent['buckets'] as List) (b as Map)['metric']: b['bucketSec']};
      expect(sizes, {'steps': 60, 'heart_rate': 60, 'distance_m': 3600, 'active_kcal': 3600});
      expect((recent['samples'] as List).first, allOf(containsPair('metric', 'weight_kg'), containsPair('id', 'w1')));
    });

    test('with no expiry from the phone the device has none', () async {
      final r = recordingApi();
      await HealthCollector(ios(), MemoryKv(), appVersion: '1', platform: AppPlatform.ios).run(r.api, iosConfig, now: now);
      expect((r.bodies.first['device'] as Map).containsKey('appExpiresAt'), isFalse);
    });

    test('the backfill keeps going past 30 days and stops after 60 empty days', () async {
      final kv = MemoryKv();
      final c = HealthCollector(ios(), kv, appVersion: '1', platform: AppPlatform.ios);
      await c.run(recordingApi().api, iosConfig, now: now);
      final first = await cursorOf(kv);
      expect(first.historyLimit, isNull);
      expect(first.done, isFalse);
      await c.run(recordingApi().api, iosConfig, now: now);
      expect((await cursorOf(kv)).done, isTrue);
      expect((await cursorOf(kv)).oldestDone, DateTime.utc(2026, 9, 21));
    });

    test('a backfill with data keeps going further back than 30 days', () async {
      final kv = MemoryKv();
      final h = _Old(ios());
      final c = HealthCollector(h, kv, appVersion: '1', platform: AppPlatform.ios);
      for (var i = 0; i < 4; i++) {
        await c.run(recordingApi().api, iosConfig, now: now);
      }
      expect((await cursorOf(kv)).oldestDone, DateTime.utc(2026, 7, 23));
      expect((await cursorOf(kv)).done, isFalse);
    });

    test('in the background it runs without any extra permission', () async {
      final r = recordingApi();
      final res = await HealthCollector(ios(), MemoryKv(), appVersion: '1', background: true, platform: AppPlatform.ios).run(r.api, iosConfig, now: now);
      expect(res.ok, isTrue);
      expect(r.bodies, isNotEmpty);
    });

    test('not asked yet says to turn Apple Health on', () async {
      final res = await HealthCollector(FakeHealth(granted: {}), MemoryKv(), appVersion: '1', platform: AppPlatform.ios).run(recordingApi().api, iosConfig, now: now);
      expect(res.ok, isFalse);
      expect(res.problem, 'Apple Health access is off');
      expect(HealthCollector(FakeHealth(), MemoryKv(), appVersion: '1', platform: AppPlatform.ios).label, 'Apple Health');
    });

    test("a workout from openGym's bundle id is passed through (the server drops it)", () async {
      final r = recordingApi();
      final h = _Workouts(ios());
      await HealthCollector(h, MemoryKv(), appVersion: '1', platform: AppPlatform.ios).run(r.api, iosConfig, now: now);
      final w = (r.bodies.first['workouts'] as List).single as Map;
      expect(w, allOf(containsPair('sourcePackage', 'app.opengym.ios'), containsPair('type', 'traditionalStrengthTraining'), containsPair('id', 'A1B2-UUID')));
    });

    test('a locked phone stops the run without moving the cursor', () async {
      final kv = MemoryKv();
      final res = await HealthCollector(_Locked(ios()), kv, appVersion: '1', platform: AppPlatform.ios).run(recordingApi().api, iosConfig, now: now);
      expect(res.ok, isFalse);
      expect(res.problem, 'Apple Health is locked until the phone is unlocked — continuing next hour');
      expect(await kv.get(HealthCollector.cursorKey), isNull);
    });

    test('the iPhone asks for the HealthKit types, not the Android permissions', () {
      expect(HealthPerms.ios.all, containsAll(['HKQuantityTypeIdentifierStepCount', 'HKQuantityTypeIdentifierHeartRate', 'HKWorkoutTypeIdentifier']));
      expect(HealthPerms.ios.all.where((p) => p.startsWith('android.')), isEmpty);
      expect(HealthPerms.of(AppPlatform.android).all, HealthPerm.all);
    });
  });
}

/// Data in every chunk, 120 days back.
class _Old extends FakeHealth {
  _Old(FakeHealth base) : super(granted: base.grantedSet);
  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async =>
      start.isBefore(now.subtract(const Duration(days: 150))) ? [] : [HealthBucket(start: start, value: 5)];
}

class _Locked extends FakeHealth {
  _Locked(FakeHealth base) : super(granted: base.grantedSet);
  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async => throw HealthLockedException();
}

class _Workouts extends FakeHealth {
  _Workouts(FakeHealth base) : super(granted: base.grantedSet);
  @override
  Future<List<HealthWorkout>> workouts(DateTime start, DateTime end) async => start.isBefore(now.subtract(const Duration(days: 3)))
      ? []
      : [HealthWorkout(id: 'A1B2-UUID', start: now.subtract(const Duration(hours: 2)), end: now.subtract(const Duration(hours: 1)), type: 'traditionalStrengthTraining', sourcePackage: 'app.opengym.ios', kcal: 300)];
}


class _ManyBuckets extends FakeHealth {
  int total = 0;
  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async {
    if (bucketSec != 60) return [];
    final n = end.difference(start).inMinutes;
    total += n;
    return [for (var i = 0; i < n; i++) HealthBucket(start: start.add(Duration(minutes: i)), value: 1)];
  }

}

/// Health Connect refusing some reads (as a SecurityException through the channel).
class _Refusing extends FakeHealth {
  _Refusing(this.refused);
  final Set<String> refused;
  PlatformException _no() => PlatformException(code: 'denied', message: 'Permission denial: reading from settings requires:android.permission.READ_DEVICE_CONFIG');
  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async {
    if (refused.contains(metric)) throw _no();
    return super.buckets(metric, start, end, bucketSec);
  }

  @override
  Future<List<HealthSample>> samples(String metric, DateTime start, DateTime end) async {
    if (refused.contains(metric)) throw _no();
    return super.samples(metric, start, end);
  }

  @override
  Future<List<HealthWorkout>> workouts(DateTime start, DateTime end) async {
    if (refused.contains('workouts')) throw _no();
    return super.workouts(start, end);
  }
}

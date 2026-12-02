import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/collectors/screen_time/screen_time_collector.dart';
import 'package:personal_dashboard/collectors/screen_time/usage_channel.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';

class FakeUsage implements UsageSource {
  FakeUsage({this.access = true, this.events = const []});
  bool access;
  List<UsageEvent> events;
  DateTime? askedFrom, askedTo;
  @override
  Future<bool> hasAccess() async => access;
  @override
  Future<void> openAccessSettings() async {}
  @override
  Future<List<UsageEvent>> queryEvents(DateTime start, DateTime end) async {
    askedFrom = start;
    askedTo = end;
    return events;
  }
  @override
  Future<String?> homePackage() async => 'com.launcher';
  @override
  Future<Map<String, String>> labels(List<String> pkgs) async => {for (final p in pkgs) p: p == 'com.instagram.android' ? 'Instagram' : p};
  @override
  Future<Uint8List?> iconPng(String pkg) async => Uint8List.fromList([137, 80, 78, 71, pkg.length]);
}

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');
final now = DateTime.utc(2026, 11, 22, 10);

({Api api, List<Map<String, dynamic>> bodies}) recordingApi({int status = 200}) {
  final bodies = <Map<String, dynamic>>[];
  final api = Api(
    const Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1').withUrls([Uri.parse('https://a.ts.net')]),
    client: MockClient((r) async {
      bodies.add(jsonDecode(r.body) as Map<String, dynamic>);
      return http.Response('{"ok":true,"stored":1}', status);
    }),
  );
  return (api: api, bodies: bodies);
}

void main() {
  final events = [
    UsageEvent(pkg: 'com.launcher', type: UsageEvent.activityResumed, ts: now.subtract(const Duration(minutes: 30))),
    UsageEvent(pkg: 'com.instagram.android', type: UsageEvent.activityResumed, ts: now.subtract(const Duration(minutes: 20))),
    UsageEvent(pkg: 'com.instagram.android', type: UsageEvent.activityPaused, ts: now.subtract(const Duration(minutes: 10))),
  ];

  test('payload uses the install id, platform android and package labels', () async {
    final r = recordingApi();
    final c = ScreenTimeCollector(FakeUsage(events: events), MemoryKv(), appVersion: '1.0.0', osBuild: '16');
    final res = await c.run(r.api, config, now: now);
    expect(res.ok, isTrue);
    expect(res.summary, 'Sent 1 session from the last 7 days');
    final body = r.bodies.single;
    expect(body['helperVersion'], 'android-app/1.0.0');
    expect(body['sentAt'], now.millisecondsSinceEpoch ~/ 1000);
    final device = (body['devices'] as List).single as Map<String, dynamic>;
    expect(device, containsPair('id', 'install-1'));
    expect(device, containsPair('name', 'android'));
    expect(device, containsPair('platform', 'android'));
    expect(device, containsPair('osBuild', '16'));
    expect(device, containsPair('source', 'usagestats'));
    expect(device['sessions'], [
      {'bundleId': 'com.instagram.android', 'start': now.subtract(const Duration(minutes: 20)).millisecondsSinceEpoch / 1000, 'end': now.subtract(const Duration(minutes: 10)).millisecondsSinceEpoch / 1000},
    ]);
    expect(body['names'], {'com.instagram.android': 'Instagram'});
    expect((body['icons'] as Map).keys, ['com.instagram.android']);
  });

  test('reads 8 days up to now (sends 7)', () async {
    final usage = FakeUsage(events: events);
    await ScreenTimeCollector(usage, MemoryKv(), appVersion: '1', osBuild: '16').run(recordingApi().api, config, now: now);
    expect(usage.askedTo, now);
    expect(usage.askedFrom, now.subtract(const Duration(days: 8)));
  });

  test('icons are sent once, and only after the dashboard took them', () async {
    final kv = MemoryKv();
    final failing = recordingApi(status: 500);
    final c = ScreenTimeCollector(FakeUsage(events: events), kv, appVersion: '1', osBuild: '16');
    expect((await c.run(failing.api, config, now: now)).ok, isFalse);
    final ok = recordingApi();
    await c.run(ok.api, config, now: now);
    expect((ok.bodies.single['icons'] as Map).keys, ['com.instagram.android']);
    final again = recordingApi();
    await c.run(again.api, config, now: now);
    expect(again.bodies.single['icons'], isEmpty);
  });

  test('at most 20 new icons per upload', () async {
    final many = [
      for (var i = 0; i < 25; i++) ...[
        UsageEvent(pkg: 'app$i', type: UsageEvent.activityResumed, ts: now.subtract(Duration(minutes: 60 - i * 2))),
        UsageEvent(pkg: 'app$i', type: UsageEvent.activityPaused, ts: now.subtract(Duration(minutes: 59 - i * 2))),
      ],
    ];
    final r = recordingApi();
    await ScreenTimeCollector(FakeUsage(events: many), MemoryKv(), appVersion: '1', osBuild: '16').run(r.api, config, now: now);
    expect((r.bodies.single['icons'] as Map).length, 20);
  });

  test('usage access off → skipped with a clear problem, nothing sent', () async {
    final r = recordingApi();
    final res = await ScreenTimeCollector(FakeUsage(access: false), MemoryKv(), appVersion: '1', osBuild: '16').run(r.api, config, now: now);
    expect(res.ok, isFalse);
    expect(res.problem, 'Usage access is off');
    expect(r.bodies, isEmpty);
  });

  test('a same-app chain cut by the sliding window edge is never sent again under a new start (no double count)', () async {
    // A YouTube visit in two pieces 1 s apart, 6 days before the first run. A day and 2 minutes later the 7-day
    // query window starts between the two pieces.
    final run1 = now;
    final s = run1.subtract(const Duration(days: 6));
    final all = [
      UsageEvent(pkg: 'yt', type: UsageEvent.activityResumed, ts: s),
      UsageEvent(pkg: 'yt', type: UsageEvent.activityPaused, ts: s.add(const Duration(minutes: 5))),
      UsageEvent(pkg: 'yt', type: UsageEvent.activityResumed, ts: s.add(const Duration(minutes: 5, seconds: 1))),
      UsageEvent(pkg: 'yt', type: UsageEvent.activityPaused, ts: s.add(const Duration(minutes: 30))),
    ];
    final usage = _WindowedUsage(all);
    final starts = <num>{};
    for (final at in [run1, run1.add(const Duration(days: 1, minutes: 2)), run1.add(const Duration(days: 1, minutes: 4))]) {
      final r = recordingApi();
      await ScreenTimeCollector(usage, MemoryKv(), appVersion: '1', osBuild: '16').run(r.api, config, now: at);
      for (final x in ((r.bodies.single['devices'] as List).single as Map)['sessions'] as List) {
        starts.add((x as Map)['start'] as num);
      }
    }
    expect(starts, {s.millisecondsSinceEpoch / 1000});
  });

  test('a 6-hour window sends only sessions starting in the last 6 h, read from a day before', () async {
    final usage = FakeUsage(events: [
      UsageEvent(pkg: 'com.old', type: UsageEvent.activityResumed, ts: now.subtract(const Duration(hours: 7))),
      UsageEvent(pkg: 'com.old', type: UsageEvent.activityPaused, ts: now.subtract(const Duration(hours: 6, minutes: 50))),
      UsageEvent(pkg: 'com.instagram.android', type: UsageEvent.activityResumed, ts: now.subtract(const Duration(hours: 5))),
      UsageEvent(pkg: 'com.instagram.android', type: UsageEvent.activityPaused, ts: now.subtract(const Duration(hours: 4))),
    ]);
    final r = recordingApi();
    final res = await ScreenTimeCollector(usage, MemoryKv(), appVersion: '1', osBuild: '16', window: const Duration(hours: 6)).run(r.api, config, now: now);
    expect(usage.askedFrom, now.subtract(const Duration(hours: 30)));
    final device = (r.bodies.single['devices'] as List).single as Map<String, dynamic>;
    expect((device['sessions'] as List).map((s) => (s as Map)['bundleId']), ['com.instagram.android']);
    expect(res.summary, 'Sent 1 session from the last 6 hours');
  });
}

/// Returns only the events inside the asked range, as Android does.
class _WindowedUsage extends FakeUsage {
  _WindowedUsage(List<UsageEvent> all) : super(events: all);
  @override
  Future<List<UsageEvent>> queryEvents(DateTime start, DateTime end) async =>
      events.where((e) => !e.ts.isBefore(start) && !e.ts.isAfter(end)).toList();
}

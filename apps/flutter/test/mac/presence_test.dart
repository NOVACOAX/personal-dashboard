import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/time.dart';
import 'package:personal_dashboard/mac/presence.dart';

import 'fake_mac_channel.dart';

Api apiWith(Future<http.Response> Function(http.Request) handler) => Api(
    const Config(urls: [], token: 'pd_x', deviceName: 'mac', installId: 'i').withUrls([Uri.parse('https://a.ts.net')]),
    client: MockClient(handler));

void main() {
  test('isoWithOffset writes the local offset', () {
    final t = DateTime(2026, 12, 2, 14, 3, 0, 412);
    final off = t.timeZoneOffset;
    final sign = off.isNegative ? '-' : '+';
    final h = off.inHours.abs().toString().padLeft(2, '0');
    final m = (off.inMinutes.abs() % 60).toString().padLeft(2, '0');
    expect(isoWithOffset(t), '2026-12-02T14:03:00$sign$h:$m');
    expect(isoWithOffset(t), isNot(endsWith('Z')));
    // A UTC time is written as the local clock.
    expect(isoWithOffset(t.toUtc()), isoWithOffset(t));
  });

  test('isoWithOffset: a negative and a half-hour offset', () {
    expect(formatWithOffset(DateTime(2026, 1, 5, 9, 7, 3), const Duration(hours: -5)), '2026-01-05T09:07:03-05:00');
    expect(formatWithOffset(DateTime(2026, 1, 5, 9, 7, 3), const Duration(hours: 5, minutes: 30)), '2026-01-05T09:07:03+05:30');
    expect(formatWithOffset(DateTime(2026, 1, 5, 9, 7, 3), Duration.zero), '2026-01-05T09:07:03+00:00');
  });

  test('posts idleSec, video and listening from the channel', () async {
    final channel = FakeMacChannel()
      ..idle = 37
      ..video = true;
    final bodies = <Map<String, dynamic>>[];
    final paths = <String>[];
    final api = apiWith((req) async {
      paths.add(req.url.path);
      bodies.add(jsonDecode(req.body) as Map<String, dynamic>);
      return http.Response('{"ok":true}', 200);
    });
    final at = DateTime(2026, 12, 2, 14, 3);
    var listening = true;
    final job = PresenceJob(channel: channel, api: () async => api, now: () => at, listening: () => listening);
    await job.step();
    listening = false;
    await job.step();
    expect(paths, ['/api/ingest/presence', '/api/ingest/presence']);
    expect(bodies[0], {'at': isoWithOffset(at), 'idleSec': 37, 'video': true, 'listening': true});
    expect(bodies[1]['listening'], false);
  });

  test('listening is reported false while macOS notifications are not allowed', () async {
    final bodies = <Map<String, dynamic>>[];
    final api = apiWith((req) async {
      bodies.add(jsonDecode(req.body) as Map<String, dynamic>);
      return http.Response('{"ok":true}', 200);
    });
    final channel = FakeMacChannel()..auth = 'denied';
    final job = PresenceJob(channel: channel, api: () async => api, now: () => DateTime(2026, 12, 2), listening: () => true);
    await job.step();
    channel.auth = 'notDetermined';
    await job.step();
    channel.auth = 'authorized';
    await job.step();
    expect(bodies.map((b) => b['listening']), [false, false, true]);
    // Reading the answer never asks: a prompt only comes from Hearth's launch.
    expect(channel.authAsks, 0);
  });

  test('an unreachable dashboard is logged once, not every minute, and once again when it answers', () async {
    var up = false;
    final api = apiWith((req) async {
      if (!up) throw http.ClientException('no route');
      return http.Response('{"ok":true}', 200);
    });
    final logged = <String>[];
    final job = PresenceJob(
        channel: FakeMacChannel(), api: () async => api, now: () => DateTime(2026, 12, 2), listening: () => false, log: logged.add);
    await job.step(); // the first ok/failing state is logged
    await job.step();
    await job.step();
    expect(logged, hasLength(1));
    expect(logged.single, contains('presence'));
    up = true;
    await job.step();
    await job.step();
    expect(logged, hasLength(2));
    expect(logged.last, contains('presence'));
  });

  test('no setup yet: nothing posted, no error', () async {
    final job = PresenceJob(channel: FakeMacChannel(), api: () async => null, now: DateTime.now, listening: () => false);
    await job.step();
  });
}

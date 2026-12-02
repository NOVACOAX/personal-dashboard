import 'dart:convert';

import 'package:fake_async/fake_async.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/time.dart';
import 'package:personal_dashboard/presence/foreground_ping.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late List<Map<String, dynamic>> bodies;
  late bool up;
  final at = DateTime(2026, 12, 2, 14, 3);

  Api api() => Api(
      const Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'i').withUrls([Uri.parse('https://a.ts.net')]),
      client: MockClient((req) async {
        if (!up) throw http.ClientException('offline');
        expect(req.url.path, '/api/ingest/presence');
        bodies.add(jsonDecode(req.body) as Map<String, dynamic>);
        return http.Response('{"ok":true}', 200);
      }));

  setUp(() {
    bodies = [];
    up = true;
  });

  test('pings at resume with idleSec 0 and every 60 s while resumed', () {
    fakeAsync((fa) {
      final p = ForegroundPing(api: () async => api(), now: () => at);
      p.didChangeAppLifecycleState(AppLifecycleState.resumed);
      fa.flushMicrotasks();
      expect(bodies, [
        {'at': isoWithOffset(at), 'idleSec': 0, 'video': false},
      ]);
      fa.elapse(const Duration(seconds: 59));
      expect(bodies, hasLength(1));
      fa.elapse(const Duration(seconds: 1));
      expect(bodies, hasLength(2));
      fa.elapse(const Duration(minutes: 3));
      expect(bodies, hasLength(5));
      p.didChangeAppLifecycleState(AppLifecycleState.paused);
    });
  });

  test('stops at paused (and inactive, hidden, detached) and never pings while paused (RF5)', () {
    for (final s in [AppLifecycleState.paused, AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.detached]) {
      bodies.clear();
      fakeAsync((fa) {
        final p = ForegroundPing(api: () async => api(), now: () => at);
        p.didChangeAppLifecycleState(AppLifecycleState.resumed);
        fa.flushMicrotasks();
        p.didChangeAppLifecycleState(s);
        fa.elapse(const Duration(hours: 8));
        expect(bodies, hasLength(1), reason: '$s');
      });
    }
  });

  test('a failed ping is dropped, the next minute tries again', () {
    fakeAsync((fa) {
      up = false;
      final p = ForegroundPing(api: () async => api(), now: () => at);
      p.didChangeAppLifecycleState(AppLifecycleState.resumed);
      fa.flushMicrotasks();
      expect(bodies, isEmpty);
      up = true;
      fa.elapse(const Duration(seconds: 60));
      expect(bodies, hasLength(1));
      p.detach();
    });
  });

  test('attached while the lifecycle state is still unknown (a background launch): no ping until resumed (RF5)', () {
    fakeAsync((fa) {
      final p = ForegroundPing(api: () async => api(), now: () => at, lifecycle: () => null);
      p.attach();
      fa.elapse(const Duration(minutes: 5));
      expect(bodies, isEmpty);
      p.didChangeAppLifecycleState(AppLifecycleState.resumed);
      fa.flushMicrotasks();
      expect(bodies, hasLength(1));
      p.detach();
    });
  });

  test('not set up: no ping, no error', () {
    fakeAsync((fa) {
      final p = ForegroundPing(api: () async => null, now: () => at);
      p.didChangeAppLifecycleState(AppLifecycleState.resumed);
      fa.elapse(const Duration(minutes: 2));
      p.detach();
    });
  });
}

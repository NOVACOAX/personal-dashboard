import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/mac/reminder_status.dart';

void main() {
  late MemoryKv kv;
  late bool up;
  late Map<String, Object?> body;

  Api api() => Api(
      const Config(urls: [], token: 'pd_x', deviceName: 'mac', installId: 'i').withUrls([Uri.parse('https://a.ts.net')]),
      client: MockClient((req) async {
        if (!up) throw http.ClientException('down');
        expect(req.url.path, '/api/reminders/status');
        return http.Response(jsonEncode(body), 200);
      }));

  setUp(() {
    kv = MemoryKv();
    up = true;
    body = {
      'quiet': true,
      'reason': 'quiet hours',
      'until': '2026-12-03T09:00:00.000Z',
      'eyeBreaks': {'on': true, 'everyMin': 25, 'resetAwayMin': 6},
    };
  });

  test('a cached quiet status is used while the dashboard is unreachable, and stops being quiet after its until (RF4)', () async {
    final repo = ReminderStatusRepo(api: () async => api(), kv: kv);
    await repo.refresh();
    up = false;
    // A new run of Hearth: the cache comes from kv.
    final again = ReminderStatusRepo(api: () async => api(), kv: kv);
    await again.refresh(); // fails, keeps the cache
    final s = again.current(DateTime.utc(2026, 12, 2, 22));
    expect(s.quiet, isTrue);
    expect(s.reason, 'quiet hours');
    expect(s.until, DateTime.utc(2026, 12, 3, 9));
    expect(s.everyMin, 25);
    expect(s.resetAwayMin, 6);
    final after = again.current(DateTime.utc(2026, 12, 3, 9, 1));
    expect(after.quiet, isFalse);
    expect(after.reason, isNull);
  });

  test('with nothing cached: defaults, not quiet', () async {
    up = false;
    final repo = ReminderStatusRepo(api: () async => api(), kv: kv);
    await repo.refresh();
    final s = repo.current(DateTime(2026, 12, 2, 1));
    expect(s.quiet, isFalse);
    expect(s.eyeOn, isTrue);
    expect(s.everyMin, 20);
    expect(s.resetAwayMin, 5);
  });
}

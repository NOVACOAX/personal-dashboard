import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/mac/day_extras.dart';

Map<String, dynamic> fixture(String name) => jsonDecode(File('test/fixtures/$name').readAsStringSync()) as Map<String, dynamic>;

const config = Config(urls: [], token: 'pd_x', deviceName: 'hearth-mac', installId: 'i');

void main() {
  final at = DateTime(2026, 11, 25, 14, 5);

  test('the fixtures give six tiles, top apps by minutes, and strip pieces inside the day', () {
    final x = DayExtras.fromJson(fixture('today.json'), fixture('timeline_day.json'), at);
    expect(x.tiles.map((t) => t.key), ['coding', 'music', 'screen', 'doom', 'watching', 'steps']);
    expect(x.tiles.first.avg30, 130);
    expect(x.tiles.last.count, 6744);
    expect(x.topApps.map((a) => a.name), ['Visual Studio Code', 'Google Chrome', 'Instagram', 'WhatsApp', 'youtube.com']);
    expect(x.topApps[2].doom, isTrue);
    expect(x.doom, (appMinutes: 30, webMinutes: 12, limitMin: 60));
    expect(x.coding.first, (name: 'project-a', minutes: 106));
    expect(x.readingMinutes, 42);
    expect(x.stepsByHour, hasLength(24));
    expect(x.fetchedAt, at);
    for (final s in x.strip) {
      expect(s.startMin, lessThan(s.endMin));
      expect(s.startMin, greaterThanOrEqualTo(0));
      expect(s.endMin, lessThanOrEqualTo(1440));
    }
    final lanes = x.strip.map((s) => s.lane).toSet();
    expect(lanes, containsAll(['coding', 'music', 'reading', 'doom', 'home', 'away']));
    // 09:07 local to 10:34 local
    expect(x.strip.firstWhere((s) => s.lane == 'coding'), (lane: 'coding', startMin: 9 * 60 + 7, endMin: 10 * 60 + 34));
    // the Instagram block is doom, Mail is not
    expect(x.strip.where((s) => s.lane == 'doom'), hasLength(2));
  });

  test('a block crossing midnight is clipped to the day', () {
    final x = DayExtras.fromJson(fixture('today.json'), fixture('timeline_day.json'), at);
    expect(x.strip.firstWhere((s) => s.lane == 'watching'), (lane: 'watching', startMin: 0, endMin: 35));
    expect(x.strip.firstWhere((s) => s.lane == 'home'), (lane: 'home', startMin: 0, endMin: 8 * 60 + 24));
  });

  test('refresh caches the answer, and a failing dashboard gives the cached one', () async {
    var online = true;
    final client = MockClient((r) async {
      if (!online) throw http.ClientException('no route');
      final body = r.url.path == '/api/today' ? fixture('today.json') : fixture('timeline_day.json');
      expect(r.url.queryParameters['date'], '2026-11-25');
      return http.Response(jsonEncode(body), 200);
    });
    final kv = MemoryKv();
    var now = at;
    final repo = DayExtrasRepo(
      api: () async => Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client),
      kv: kv,
      now: () => now,
    );
    expect(await repo.cached(), isNull);
    final fresh = await repo.refresh();
    expect(fresh!.fetchedAt, at);
    online = false;
    now = at.add(const Duration(hours: 1));
    final stale = await repo.refresh();
    expect(stale!.fetchedAt, at, reason: 'the last answer, with its own time');
    expect(stale.tiles, hasLength(6));
    final fromDisk = await DayExtrasRepo(api: () async => null, kv: kv, now: () => now).cached();
    expect(fromDisk!.fetchedAt, at);
  });

  test("yesterday's answer is not today's: after midnight with no dashboard there is none", () async {
    final kv = MemoryKv();
    final client = MockClient((r) async => http.Response(jsonEncode(r.url.path == '/api/today' ? fixture('today.json') : fixture('timeline_day.json')), 200));
    var now = DateTime(2026, 11, 25, 23, 50);
    final api = Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client);
    await DayExtrasRepo(api: () async => api, kv: kv, now: () => now).refresh();
    now = DateTime(2026, 11, 26, 0, 10);
    final offline = DayExtrasRepo(api: () async => Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: MockClient((_) async => throw http.ClientException('off'))), kv: kv, now: () => now);
    expect(await offline.cached(), isNull);
    expect(await offline.refresh(), isNull);
  });
}

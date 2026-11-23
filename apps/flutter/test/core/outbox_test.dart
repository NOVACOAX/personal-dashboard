import 'dart:convert';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/outbox.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'i');

Api apiWith(Future<http.Response> Function(http.Request r) handler) =>
    Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient(handler));

void main() {
  late AppDb db;
  late Outbox outbox;
  setUp(() {
    db = AppDb(NativeDatabase.memory());
    outbox = Outbox(db);
  });
  tearDown(() => db.close());

  test('enqueue → drain posts once with the same clientId', () async {
    final id = await outbox.enqueue('/api/habits/log', {'habit': 'water'});
    expect(await outbox.pending(), 1);
    final sent = <Map<String, dynamic>>[];
    final res = await outbox.drain(apiWith((r) async {
      sent.add(jsonDecode(r.body) as Map<String, dynamic>);
      return http.Response('{}', 200);
    }));
    expect(sent, [{'habit': 'water', 'clientId': id}]);
    expect(res.sent, 1);
    expect(await outbox.pending(), 0);
  });

  test('a re-drain after a 2xx sends nothing', () async {
    await outbox.enqueue('/p', {'a': 1});
    var calls = 0;
    final api = apiWith((r) async {
      calls++;
      return http.Response('{}', 200);
    });
    await outbox.drain(api);
    await outbox.drain(api);
    expect(calls, 1);
  });

  test('a network error keeps the item and stops the drain', () async {
    await outbox.enqueue('/p', {'a': 1});
    await outbox.enqueue('/p', {'a': 2});
    var calls = 0;
    final res = await outbox.drain(apiWith((r) async {
      calls++;
      throw const SocketException('down');
    }));
    expect(calls, 1);
    expect(res.offline, isTrue);
    expect(await outbox.pending(), 2);
  });

  test('a retry sends the same clientId as the first try', () async {
    final id = await outbox.enqueue('/p', {'a': 1});
    await outbox.drain(apiWith((r) async => throw const SocketException('down')));
    late Map<String, dynamic> body;
    await outbox.drain(apiWith((r) async {
      body = jsonDecode(r.body) as Map<String, dynamic>;
      return http.Response('{}', 200);
    }));
    expect(body['clientId'], id);
  });

  test('a 4xx marks the item failed and keeps it for the status screen; the next item still goes', () async {
    await outbox.enqueue('/bad', {'a': 1});
    await outbox.enqueue('/good', {'a': 2});
    final res = await outbox.drain(apiWith((r) async => r.url.path == '/bad' ? http.Response('{"statusMessage":"Bad log"}', 400) : http.Response('{}', 200)));
    expect(res.sent, 1);
    expect(res.failed, 1);
    expect(await outbox.pending(), 0);
    final failed = await outbox.failedItems();
    expect(failed.single.path, '/bad');
    expect(failed.single.error, 'Bad log');
  });

  test('401, 408, 429 and 5xx keep the item pending and stop', () async {
    for (final status in [401, 408, 429, 503]) {
      final o = Outbox(AppDb(NativeDatabase.memory()));
      await o.enqueue('/p', {'a': 1});
      await o.enqueue('/p', {'a': 2});
      var calls = 0;
      await o.drain(apiWith((r) async {
        calls++;
        return http.Response('{}', status);
      }));
      expect(calls, 1, reason: '$status');
      expect(await o.pending(), 2, reason: '$status');
    }
  });

  test('the key-value store keeps values', () async {
    final kv = DbKv(db);
    expect(await kv.get('x'), isNull);
    await kv.set('x', '1');
    await kv.set('x', '2');
    expect(await kv.get('x'), '2');
  });

  test('waits for the other connection instead of failing with "database is locked"', () async {
    final row = await db.customSelect('pragma busy_timeout').getSingle();
    expect(row.data.values.single, 5000);
  });
}

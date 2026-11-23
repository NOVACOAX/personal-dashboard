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

  test('pendingItems lists what waits, with its method, path and body', () async {
    final a = await outbox.enqueue('/api/habits/logs', {'habitKey': 'water'});
    final b = await outbox.enqueue('/api/habits/3/goal', {'target': 2500}, method: 'PUT');
    final items = await outbox.pendingItems();
    expect(items.map((i) => (i.clientId, i.method, i.path)), [(a, 'POST', '/api/habits/logs'), (b, 'PUT', '/api/habits/3/goal')]);
    expect(items.first.body, {'habitKey': 'water', 'clientId': a});
  });

  test('a PUT, PATCH or DELETE is sent with its own method', () async {
    await outbox.enqueue('/api/habits/3/goal', {'target': 2500}, method: 'PUT');
    await outbox.enqueue('/api/habits/3', {}, method: 'DELETE');
    final seen = <String>[];
    await outbox.drain(apiWith((r) async {
      seen.add('${r.method} ${r.url.path}');
      return http.Response('{}', 200);
    }));
    expect(seen, ['PUT /api/habits/3/goal', 'DELETE /api/habits/3']);
  });

  test('cancel takes back an item still waiting, and says false once it was sent', () async {
    final a = await outbox.enqueue('/p', {'a': 1});
    final b = await outbox.enqueue('/p', {'a': 2});
    expect(await outbox.cancel(a), isTrue);
    final sent = <Object?>[];
    await outbox.drain(apiWith((r) async {
      sent.add((jsonDecode(r.body) as Map)['clientId']);
      return http.Response('{}', 200);
    }));
    expect(sent, [b]);
    expect(await outbox.cancel(b), isFalse);
  });

  test('an item being sent can not be cancelled', () async {
    final a = await outbox.enqueue('/p', {'a': 1});
    late bool cancelled;
    await outbox.drain(apiWith((r) async {
      cancelled = await outbox.cancel(a);
      return http.Response('{}', 200);
    }));
    expect(cancelled, isFalse);
  });

  test('an item that went offline while sending waits again', () async {
    await outbox.enqueue('/p', {'a': 1});
    await outbox.drain(apiWith((r) async => throw const SocketException('down')));
    expect((await outbox.pendingItems()).length, 1);
    expect(await outbox.pending(), 1);
  });

  test('a refused item can be handled by the caller instead of failing', () async {
    await outbox.enqueue('/api/reading/timer', {'bookId': 1});
    final refused = <(String, int, String)>[];
    final res = await outbox.drain(
      apiWith((r) async => http.Response('{"statusMessage":"A timer was already running for Web Book"}', 409)),
      onRefused: (item, e) async {
        refused.add((item.path, e.status, e.message));
        return true;
      },
    );
    expect(refused, [('/api/reading/timer', 409, 'A timer was already running for Web Book')]);
    expect(res.failed, 0);
    expect(await outbox.failedItems(), isEmpty);
    expect(await outbox.pending(), 0);
  });

  test('an item another drain is sending holds back the ones after it (first in, first out)', () async {
    final a = await outbox.enqueue('/p', {'a': 1});
    await outbox.enqueue('/undo', {'target': a});
    // Another drain (the widget's background run, say) has claimed the first item and is still sending it.
    await db.customStatement("update outbox set status = 'sending', sending_at = ? where client_id = ?", [DateTime.now().millisecondsSinceEpoch, a]);
    final sent = <String>[];
    await outbox.drain(apiWith((r) async {
      sent.add(r.url.path);
      return http.Response('{}', 200);
    }));
    expect(sent, isEmpty);
  });

  test('sent items wait as sent until a refresh after them, and are not sent again', () async {
    await outbox.enqueue('/p', {'a': 1});
    await outbox.drain(apiWith((r) async => http.Response('{}', 200)));
    expect(await outbox.pending(), 0);
    expect((await outbox.pendingItems()).single.sent, isTrue);
    var calls = 0;
    await outbox.drain(apiWith((r) async {
      calls++;
      return http.Response('{}', 200);
    }));
    expect(calls, 0);
    await outbox.purgeSent(DateTime.now().add(const Duration(seconds: 1)));
    expect(await outbox.pendingItems(), isEmpty);
  });

  test('build 1\'s database (schema 1) upgrades: its waiting items stay and can be sent and cancelled', () async {
    final old = AppDb(NativeDatabase.memory(setup: (raw) {
      raw.execute("create table outbox (client_id text primary key, path text not null, body text not null, created_at integer not null, status text not null default 'pending', error text)");
      raw.execute('create table kv (key text primary key, value text not null)');
      raw.execute("insert into outbox (client_id, path, body, created_at) values ('old', '/p', '{\"clientId\":\"old\"}', 1)");
      raw.execute('pragma user_version = 1');
    }));
    final o = Outbox(old);
    expect((await o.pendingItems()).single.clientId, 'old');
    final b = await o.enqueue('/p', {'a': 2});
    expect(await o.cancel(b), isTrue);
    final res = await o.drain(apiWith((r) async => http.Response('{}', 200)));
    expect(res.sent, 1);
    await old.close();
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

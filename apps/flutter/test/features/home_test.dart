import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/features/home/home_screen.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

import '../support/fakes.dart';

final config = Config(urls: [Uri.parse('https://a.ts.net:10000')], token: 'pd_x', deviceName: 'android', installId: 'install-1');

Map<String, dynamic> today({int steps = 6214, double screen = 192, double doom = 42}) => {
      'date': '2026-11-23',
      'tiles': [
        {'key': 'screen', 'minutes': screen, 'avg30': 200, 'better': 'less', 'note': 'Mac 2 h 1 m · iPhone 13 m · Android 58 m'},
        {'key': 'doom', 'minutes': doom, 'avg30': 50, 'better': 'less', 'note': 'iPhone 0 m · Android 42 m · Mac web 0 m'},
        {'key': 'steps', 'minutes': null, 'count': steps, 'avg30': 7820, 'better': 'more', 'note': 'android'},
      ],
      'screen': {'apps': [], 'doom': {'appMinutes': doom, 'webMinutes': 0, 'limitMin': 60}},
    };

void main() {
  testWidgets('shows today from the dashboard', (t) async {
    final kv = MemoryKv();
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async => http.Response(jsonEncode(today()), 200), kv: kv), config: config)));
    await t.pumpAndSettle();
    expect(find.text('Today'), findsOneWidget);
    expect(find.text('Monday 23 November'), findsOneWidget);
    expect(find.text('6,214'), findsOneWidget);
    expect(find.text('avg 7,820'), findsOneWidget);
    expect(find.text('3h 12m'), findsOneWidget);
    expect(find.text('42m'), findsOneWidget);
    expect(find.text('of 1h'), findsOneWidget);
    expect(find.text('18m left'), findsOneWidget);
    expect(find.text('Android 58 m'), findsOneWidget);
    expect(await kv.get('today.cache'), isNotNull);
  });

  testWidgets('shows cached numbers and the "updated" time when the API fails', (t) async {
    final kv = MemoryKv();
    await kv.set('today.cache', jsonEncode({'fetchedAt': DateTime(2026, 11, 23, 9, 12).toIso8601String(), 'today': today(steps: 4980, doom: 68)}));
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async => throw http.ClientException('offline'), kv: kv), config: config)));
    await t.pumpAndSettle();
    expect(find.text('4,980'), findsOneWidget);
    expect(find.text('Offline · updated 09:12'), findsOneWidget);
    expect(find.text('8m over'), findsOneWidget);
  });

  testWidgets('steps say where they come from before any arrive', (t) async {
    final body = today();
    (body['tiles'] as List)[2] = {'key': 'steps', 'minutes': null, 'count': null, 'avg30': null, 'better': 'more', 'note': 'Comes with the phone app'};
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async => http.Response(jsonEncode(body), 200)), config: config)));
    await t.pumpAndSettle();
    expect(find.text('—'), findsOneWidget);
    expect(find.text('No steps yet — allow Health Connect'), findsOneWidget);
  });

  testWidgets('a sync that throws (e.g. a locked database) leaves the screen working', (t) async {
    final sync = _ThrowingSync();
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async => http.Response(jsonEncode(today()), 200), sync: sync), config: config, syncOnOpen: true)));
    await t.pumpAndSettle();
    expect(find.text('6,214'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
  testWidgets('asks the dashboard for today by date', (t) async {
    final asked = <Uri>[];
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async {
      asked.add(r.url);
      return http.Response(jsonEncode(today()), 200);
    }), config: config)));
    await t.pumpAndSettle();
    expect(asked.first.path, '/api/today');
    expect(asked.first.queryParameters, {'date': '2026-11-23'});
  });

  testWidgets('an error answer is not called offline', (t) async {
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async => http.Response('{"statusMessage":"Bad"}', 400)), config: config)));
    await t.pumpAndSettle();
    expect(find.text("Couldn't load today"), findsOneWidget);
    expect(find.textContaining('Offline'), findsNothing);
  });
}

class _ThrowingSync extends FakeSync {
  @override
  Future<SyncReport> syncNow(Config c) async => throw StateError('database is locked');
}

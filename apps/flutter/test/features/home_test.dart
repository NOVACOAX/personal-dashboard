import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:drift/native.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/features/home/home_screen.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

import '../habits/fake_dashboard.dart';
import '../habits/fixtures.dart' as hx;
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

/// Answers `/api/habits/today` with the habits fixture and everything else with [body].
Future<http.Response> Function(http.Request) both(Object body, {int status = 200}) => (r) async =>
    r.url.path == '/api/habits/today' && status == 200 ? http.Response(jsonEncode(hx.todayJson()), 200) : http.Response(body is String ? body : jsonEncode(body), status);

Widget home(FakeDashboard d, {FakeSync? sync}) => MaterialApp(home: HomeScreen(deps: fakeDeps(d.handle, sync: sync), config: config));

void main() {
  testWidgets('habits come first, in order, with their progress, then the glance', (t) async {
    final d = FakeDashboard()..glance = today();
    await t.pumpWidget(home(d));
    await t.pumpAndSettle();
    expect(find.text('0 of 8 glasses'), findsOneWidget);
    expect(find.text('2 plants due'), findsOneWidget);
    expect(find.text('6,214 of 8,000'), findsOneWidget);
    expect(find.text('12 of 20 min'), findsOneWidget);
    expect(find.text('42m of 1h'), findsOneWidget);
    expect(find.text('Mon, Wed, Fri'), findsOneWidget);
    final y = [for (final n in ['Water', 'Plants', 'Reading', 'Doom-scrolling', 'Stretch', 'At a glance']) t.getTopLeft(find.text(n).first).dy];
    expect([...y]..sort(), y);
    await t.scrollUntilVisible(find.text('avg 7,820'), 200);
    expect(find.text('avg 7,820'), findsOneWidget);
  });

  testWidgets('+1 adds a glass at once, offline too, and Undo takes it off', (t) async {
    final d = FakeDashboard()..glance = today();
    final deps = fakeDeps(d.handle);
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: deps, config: config)));
    await t.pumpAndSettle();
    d.online = false;
    await t.tap(find.text('+1'));
    await t.pumpAndSettle();
    expect(find.text('1 of 8 glasses'), findsOneWidget);
    expect(find.text('Waiting to send'), findsOneWidget);
    expect(find.text('Glass added · 1 of 8'), findsOneWidget);
    await t.tap(find.text('Undo'));
    await t.pumpAndSettle();
    expect(find.text('0 of 8 glasses'), findsOneWidget);
    expect(await deps.habits.outbox.pending(), 0);
    await t.pump(const Duration(seconds: 10));
  });

  testWidgets('the glass snackbar goes away by itself', (t) async {
    final d = FakeDashboard()..glance = today();
    await t.pumpWidget(home(d));
    await t.pumpAndSettle();
    await t.tap(find.text('+1'));
    await t.pumpAndSettle();
    expect(find.text('Glass added · 1 of 8'), findsOneWidget);
    await t.pump(const Duration(seconds: 5));
    await t.pumpAndSettle();
    expect(find.text('Glass added · 1 of 8'), findsNothing);
  });

  testWidgets('a long press on +1 takes the last glass back', (t) async {
    final d = FakeDashboard()..glance = today();
    await t.pumpWidget(home(d));
    await t.pumpAndSettle();
    await t.tap(find.text('+1'));
    await t.pumpAndSettle();
    expect(d.glasses, hasLength(1));
    await t.longPress(find.text('+1'));
    await t.pumpAndSettle();
    expect(d.glasses, isEmpty);
    expect(find.text('0 of 8 glasses'), findsOneWidget);
    await t.pump(const Duration(seconds: 10));
  });

  testWidgets('"Water all" marks the plants watered', (t) async {
    final d = FakeDashboard()..glance = today();
    await t.pumpWidget(home(d));
    await t.pumpAndSettle();
    await t.tap(find.text('Water all'));
    await t.pumpAndSettle();
    expect(find.text('All watered'), findsOneWidget);
  });

  testWidgets('ticking an own habit marks it done', (t) async {
    final d = FakeDashboard()..glance = today();
    await t.pumpWidget(home(d));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Mark Stretch done'));
    await t.pumpAndSettle();
    expect(find.text('Done'), findsOneWidget);
    expect(d.ticks, hasLength(1));
  });

  testWidgets('a refresh error keeps the cached habits and the chip says offline', (t) async {
    final d = FakeDashboard()..glance = today();
    final db = AppDb(NativeDatabase.memory());
    final first = fakeDeps(d.handle, db: db);
    await first.habits.refresh();
    d.online = false;
    final kv = MemoryKv();
    await kv.set('today.cache', jsonEncode({'fetchedAt': DateTime(2026, 11, 23, 9, 12).toIso8601String(), 'today': today()}));
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(d.handle, db: db, kv: kv), config: config)));
    await t.pumpAndSettle();
    expect(find.text('0 of 8 glasses'), findsOneWidget);
    expect(find.text('Offline · updated 09:12'), findsOneWidget);
  });

  testWidgets('shows today from the dashboard', (t) async {
    final kv = MemoryKv();
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(both(today()), kv: kv), config: config)));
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
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(both(body)), config: config)));
    await t.pumpAndSettle();
    expect(find.text('—'), findsOneWidget);
    expect(find.text('No steps yet — allow Health Connect'), findsOneWidget);
  });

  testWidgets('a sync that throws (e.g. a locked database) leaves the screen working', (t) async {
    final sync = _ThrowingSync();
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(both(today()), sync: sync), config: config, syncOnOpen: true)));
    await t.pumpAndSettle();
    expect(find.text('6,214'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
  testWidgets('asks the dashboard for today by date', (t) async {
    final asked = <Uri>[];
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps((r) async {
      asked.add(r.url);
      return both(today())(r);
    }), config: config)));
    await t.pumpAndSettle();
    final glance = asked.firstWhere((u) => u.path == '/api/today');
    expect(glance.queryParameters, {'date': '2026-11-23'});
    expect(asked.firstWhere((u) => u.path == '/api/habits/today').queryParameters, {'date': '2026-11-23'});
  });

  testWidgets('an error answer is not called offline', (t) async {
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(both('{"statusMessage":"Bad"}', status: 400)), config: config)));
    await t.pumpAndSettle();
    expect(find.text("Couldn't load today"), findsOneWidget);
    expect(find.textContaining('Offline'), findsNothing);
  });

  testWidgets('on the iPhone, Today warns 2 days before the app must be re-signed', (t) async {
    final d = FakeDashboard()..glance = today();
    // fakeDeps' clock: Mon 23 Nov 2026 10:44; the profile ends Wed 25 Nov 14:45.
    final health = FakeHealth()..expiresAt = DateTime(2026, 11, 25, 14, 45).millisecondsSinceEpoch ~/ 1000;
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(d.handle, health: health, platform: AppPlatform.ios), config: config)));
    await t.pumpAndSettle();
    expect(find.text('Hearth stops working on Wed 25 Nov — re-sign it from the Mac'), findsOneWidget);
  });

  testWidgets('on Android, Today never shows the re-sign banner', (t) async {
    final d = FakeDashboard()..glance = today();
    final health = FakeHealth()..expiresAt = DateTime(2026, 11, 24).millisecondsSinceEpoch ~/ 1000;
    await t.pumpWidget(MaterialApp(home: HomeScreen(deps: fakeDeps(d.handle, health: health), config: config)));
    await t.pumpAndSettle();
    expect(find.textContaining('Hearth stops working'), findsNothing);
  });
}

class _ThrowingSync extends FakeSync {
  @override
  Future<SyncReport> syncNow(Config c) async => throw StateError('database is locked');
}

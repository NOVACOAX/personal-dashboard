import 'dart:convert';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/features/settings/live_tracking_screen.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/widgets/widget_inbox.dart';

import '../habits/fake_dashboard.dart';
import '../habits/fixtures.dart';
import '../support/fakes.dart';
import '../widgets/widget_actions_test.dart' show FakeSink;

const doomList = {
  'list': [
    {
      'label': 'Instagram',
      'bundleIds': ['com.burbn.instagram', 'com.instagram.android'],
      'domains': ['instagram.com'],
    },
    {
      'label': 'TikTok',
      'bundleIds': ['com.zhiliaoapp.musically'],
      'domains': ['tiktok.com'],
    },
    {
      'label': 'YouTube',
      'bundleIds': ['com.google.ios.youtube'],
      'domains': ['youtube.com'],
    },
  ],
  'limitMin': 60,
};

/// What the "Log app event" action leaves in the App Group when it couldn't reach the dashboard
/// (`ios/Runner/LogAppEventIntent.swift`).
void queuedEvent(
  Directory group,
  String id,
  String app,
  String event,
  DateTime at,
) {
  final dir = Directory('${group.path}/${WidgetInbox.appEventsDir}')
    ..createSync(recursive: true);
  File('${dir.path}/$id.json').writeAsStringSync(
    jsonEncode({
      'clientId': id,
      'deviceId': 'install-1',
      'appName': app,
      'event': event,
      'at': at.toUtc().toIso8601String(),
      'utcOffsetMin': 180,
    }),
  );
}

/// The iPhone's apps over the last 14 days (GET /api/screentime/apps), most-used first.
const topApps = [
  {'bundleId': 'com.burbn.instagram', 'name': 'Instagram', 'device': 'iPhone', 'minutes': 2000},
  {'bundleId': 'net.whatsapp.WhatsApp', 'name': 'WhatsApp', 'device': 'iPhone', 'minutes': 1120},
  {'bundleId': 'com.apple.mobilesafari', 'name': 'Safari', 'device': 'iPhone', 'minutes': 420},
  {'bundleId': 'com.duolingo.DuolingoMobile', 'name': 'Duolingo', 'device': 'iPhone', 'minutes': 140},
  {'bundleId': 'com.google.ios.youtube', 'name': 'YouTube', 'device': 'iPhone', 'minutes': 100},
];

void main() {
  late Directory box;
  setUp(() => box = Directory.systemTemp.createTempSync('group'));
  tearDown(() => box.deleteSync(recursive: true));

  Future<http.Response> answer(
    http.Request r, {
    Map<String, dynamic>? last,
  }) async {
    if (r.url.path == '/api/settings/doom-list') {
      return http.Response(jsonEncode(doomList), 200);
    }
    if (r.url.path == '/api/screentime/apps') {
      expect(r.url.queryParameters['device'], 'iphone');
      return http.Response(jsonEncode(topApps), 200);
    }
    if (r.url.path == '/api/app/status') {
      return http.Response(
        jsonEncode({
          'screentime': {'lastIngestAt': null},
          'health': {},
          'app': null,
          'shortcuts': last,
        }),
        200,
      );
    }
    return http.Response('{}', 404);
  }

  testWidgets(
    'the screen lists the tracked apps from the doom list and the steps, and caches the list for the action',
    (t) async {
      final configs = MemoryConfigStore()
        ..saved = testConfig.withUrls([Uri.parse('https://a.ts.net:10000')]);
      final deps = fakeDeps(
        (r) => answer(r),
        configs: configs,
        platform: AppPlatform.ios,
        appGroup: box,
      );
      t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.pumpWidget(MaterialApp(home: LiveTrackingScreen(deps: deps)));
      await t.pumpAndSettle();
      expect(find.text('Live app tracking'), findsOneWidget);
      for (final app in ['Instagram', 'TikTok', 'YouTube']) {
        expect(find.text(app), findsOneWidget);
      }
      expect(find.textContaining('Log app event'), findsWidgets);
      expect(find.textContaining('Is Opened'), findsOneWidget);
      expect(find.textContaining('Is Closed'), findsOneWidget);
      // iOS doesn't tell the action which app opened: one pair of automations per app, App set (never Ask Each Time).
      expect(find.textContaining('not Ask Each Time'), findsOneWidget);
      expect(find.textContaining('two automations for each app'), findsOneWidget);
      expect(find.textContaining('Shortcut Input'), findsNothing);
      expect(find.text('Open Shortcuts'), findsOneWidget);
      expect(
        jsonDecode(File('${box.path}/$trackedAppsFile').readAsStringSync()),
        ['Instagram', 'TikTok', 'YouTube'],
      );
      expect(
        find.text('Nothing yet — open one of these apps, then come back'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    '"Test it" shows the last session the dashboard got and remembers it for Permissions',
    (t) async {
      final configs = MemoryConfigStore()
        ..saved = testConfig.withUrls([Uri.parse('https://a.ts.net:10000')]);
      final kv = MemoryKv();
      final last = {
        'app': 'Instagram',
        'start': '2026-11-23T07:38:00.000Z',
        'end': '2026-11-23T07:41:00.000Z',
        'durationSec': 180,
      };
      final deps = fakeDeps(
        (r) => answer(r, last: last),
        configs: configs,
        kv: kv,
        platform: AppPlatform.ios,
        appGroup: box,
      );
      t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.pumpWidget(MaterialApp(home: LiveTrackingScreen(deps: deps)));
      await t.pumpAndSettle();
      expect(
        find.text('Dashboard got: Instagram closed 10:41 · 3 min'),
        findsOneWidget,
      );
      expect(await kv.get(liveLastKey), 'Instagram closed 10:41');
    },
  );

  testWidgets(
    'lists the top iPhone apps not on the doom list, with minutes a day, and marks the ones to type under Other app',
    (t) async {
      final configs = MemoryConfigStore()..saved = testConfig.withUrls([Uri.parse('https://a.ts.net:10000')]);
      final deps = fakeDeps((r) => answer(r), configs: configs, platform: AppPlatform.ios, appGroup: box);
      t.view.physicalSize = const Size(800, 2400);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.reset);
      await t.pumpWidget(MaterialApp(home: LiveTrackingScreen(deps: deps)));
      await t.pumpAndSettle();
      expect(find.text('Your most-used iPhone apps'), findsOneWidget);
      expect(find.text('WhatsApp · 1 h 20 min a day'), findsOneWidget);
      expect(find.text('Safari · 30 min a day'), findsOneWidget);
      expect(find.text('Duolingo · 10 min a day'), findsOneWidget);
      // Doom apps are listed above already, not again here.
      expect(find.textContaining('Instagram ·'), findsNothing);
      expect(find.textContaining('YouTube ·'), findsNothing);
      // An app with a case of its own needs nothing typed; one without says what to type.
      expect(find.text('pick Other app and type "Duolingo"'), findsOneWidget);
      expect(find.textContaining('type "WhatsApp"'), findsNothing);
      expect(find.textContaining('your most-used apps'), findsOneWidget);
    },
  );

  test("the Dart list of the action's apps matches the Swift enum's cases", () {
    final swift = File('ios/Runner/LogAppEventIntent.swift').readAsStringSync();
    final start = swift.indexOf('enum TrackedApp');
    final body = swift.substring(start, swift.indexOf('static let typeDisplayRepresentation', start));
    final cases = RegExp(r'^\s*case (.+)$', multiLine: true)
        .allMatches(body)
        .expand((m) => m.group(1)!.split(','))
        .map((c) => c.trim())
        .where((c) => c.isNotEmpty)
        .toList();
    expect(cases, contains('other'));
    expect(shortcutApps, hasLength(cases.length));
    expect(shortcutApps, containsAll(['Instagram', 'WhatsApp', 'LinkedIn', 'Netflix', 'Other app']));
  });

  group('app events the action queued', () {
    late AppDb db;
    late FakeDashboard dash;
    late HabitsRepo repo;
    setUp(() async {
      db = AppDb(NativeDatabase.memory());
      dash = FakeDashboard();
      repo = HabitsRepo(
        db: db,
        kv: DbKv(db),
        api: () async => dash.api(),
        now: () => now,
      );
      await repo.refresh();
    });
    tearDown(() => db.close());

    test(
      'are sent once by the next sync, in order, and the folder is emptied',
      () async {
        queuedEvent(
          box,
          'ev-2',
          'Instagram',
          'closed',
          now.subtract(const Duration(minutes: 2)),
        );
        queuedEvent(
          box,
          'ev-1',
          'Instagram',
          'opened',
          now.subtract(const Duration(minutes: 9)),
        );
        dash.online = false;
        await WidgetInbox(box).drain(repo, FakeSink());
        expect(
          Directory('${box.path}/${WidgetInbox.appEventsDir}').listSync(),
          isEmpty,
        );
        final items = await repo.outbox.pendingItems();
        expect(items.map((i) => (i.path, i.clientId)), [
          ('/api/ingest/app-event', 'ev-1'),
          ('/api/ingest/app-event', 'ev-2'),
        ]);
        expect(items.first.body, containsPair('event', 'opened'));
        // The same file again (a crash before it was deleted): still once.
        queuedEvent(
          box,
          'ev-1',
          'Instagram',
          'opened',
          now.subtract(const Duration(minutes: 9)),
        );
        await WidgetInbox(box).drain(repo, FakeSink());
        dash.online = true;
        await repo.sync();
        expect(dash.appEvents, ['ev-1', 'ev-2']);
        expect(await repo.outbox.pending(), 0);
      },
    );
  });
}

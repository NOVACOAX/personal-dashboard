import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/features/home/home_screen.dart';
import 'package:personal_dashboard/features/home/wide_column.dart';
import 'package:personal_dashboard/features/status/web_card.dart';
import 'package:personal_dashboard/mac/day_extras.dart';

import '../../habits/fake_dashboard.dart';
import '../../support/fakes.dart';

Map<String, dynamic> fixture(String name) => jsonDecode(File('test/fixtures/$name').readAsStringSync()) as Map<String, dynamic>;
final config = Config(urls: [Uri.parse('https://a.ts.net:10000')], token: 'pd_x', deviceName: 'hearth-mac', installId: 'i');

Future<void> size(WidgetTester t, double w, double h) async {
  t.view.physicalSize = Size(w, h);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
}

void main() {
  final extras = DayExtras.fromJson(fixture('today.json'), fixture('timeline_day.json'), DateTime(2026, 11, 25, 14, 5));

  testWidgets('the column shows when its data is from', (t) async {
    await size(t, 700, 900);
    await t.pumpWidget(MaterialApp(home: Scaffold(body: WideColumn(extras: extras, onOpen: (_) {}))));
    expect(find.text('Updated 14:05'), findsOneWidget);
    expect(find.text('Visual Studio Code'), findsOneWidget);
    expect(find.text('Coding today'), findsOneWidget);
    expect(find.text('Reading today'), findsOneWidget);
    expect(find.text('42 min'), findsOneWidget);
  });

  testWidgets('with no answer yet it says it is waiting, not an empty column', (t) async {
    await size(t, 700, 900);
    await t.pumpWidget(const MaterialApp(home: Scaffold(body: WideColumn(extras: null))));
    expect(find.text('Waiting for the dashboard'), findsOneWidget);
  });

  testWidgets('clicking a section opens its web page', (t) async {
    await size(t, 700, 900);
    final opened = <String>[];
    await t.pumpWidget(MaterialApp(home: Scaffold(body: WideColumn(extras: extras, onOpen: opened.add))));
    await t.tap(find.text('Screen time today'));
    expect(opened, ['/screen-time']);
  });

  testWidgets('Today on a 1100-wide Mac window shows the column, and at 600 it does not', (t) async {
    final d = FakeDashboard();
    for (final (w, shown) in [(1100.0, true), (600.0, false)]) {
      await size(t, w, 720);
      final deps = fakeDeps(d.handle, platform: AppPlatform.macos);
      await t.pumpWidget(MaterialApp(home: HomeScreen(key: ValueKey(w), deps: deps, config: config)));
      await t.pumpAndSettle();
      expect(find.byType(WideColumn), shown ? findsOneWidget : findsNothing);
    }
  });

  testWidgets('the Websites card says when the last visit came, and warns after two days', (t) async {
    final now = DateTime(2026, 11, 25, 14, 5);
    await t.pumpWidget(MaterialApp(home: Scaffold(body: WebCard(lastVisitAt: DateTime(2026, 11, 25, 14, 2), now: now))));
    expect(find.text('Last visit 14:02'), findsOneWidget);
    await t.pumpWidget(MaterialApp(home: Scaffold(body: WebCard(lastVisitAt: DateTime(2026, 11, 22, 9), now: now))));
    expect(find.textContaining('No website data for 3 days'), findsOneWidget);
  });
}

import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/shell.dart';
import 'package:personal_dashboard/core/config.dart';

import '../habits/fake_dashboard.dart';
import '../support/fakes.dart';

final config = Config(urls: [Uri.parse('https://a.ts.net:10000')], token: 'pd_x', deviceName: 'android', installId: 'install-1');

void main() {
  testWidgets('the bottom bar has Today, Habits, Reading and Settings', (t) async {
    final d = FakeDashboard();
    await t.pumpWidget(MaterialApp(home: MainShell(deps: fakeDeps(d.handle), config: config)));
    await t.pumpAndSettle();
    final bar = find.byType(NavigationBar);
    for (final label in ['Today', 'Habits', 'Reading', 'Settings']) {
      expect(find.descendant(of: bar, matching: find.text(label)), findsOneWidget);
    }
    await t.tap(find.descendant(of: bar, matching: find.text('Settings')));
    await t.pumpAndSettle();
    expect(find.text('Disconnect this phone'), findsOneWidget);
    expect(jsonEncode(d.requests).contains('/api/habits/today'), isTrue);
  });

  testWidgets('taps that waited offline go out as soon as the network is back', (t) async {
    final d = FakeDashboard();
    final net = StreamController<bool>.broadcast();
    final deps = fakeDeps(d.handle, networkUp: net.stream);
    await t.pumpWidget(MaterialApp(home: MainShell(deps: deps, config: config)));
    await t.pumpAndSettle();
    d.online = false;
    await deps.habits.addGlass();
    await t.pumpAndSettle();
    expect(d.glasses, isEmpty);
    d.online = true;
    net.add(true);
    await t.pumpAndSettle();
    expect(d.glasses, hasLength(1));
    await net.close();
  });
}

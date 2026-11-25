import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/app/shell.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/features/habits/habit_detail_screen.dart';
import 'package:personal_dashboard/features/habits/habits_screen.dart';
import 'package:personal_dashboard/features/status/status_screen.dart';

import '../mac/fake_mac_channel.dart';

import '../habits/fake_dashboard.dart';
import '../support/fakes.dart';

final config = Config(urls: [Uri.parse('https://a.ts.net:10000')], token: 'pd_x', deviceName: 'hearth-mac', installId: 'install-1');

Future<void> size(WidgetTester t, double w, double h) async {
  t.view.physicalSize = Size(w, h);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
}

void main() {
  testWidgets('a wide window has a navigation rail and no bottom bar', (t) async {
    await size(t, 1100, 720);
    await t.pumpWidget(MaterialApp(home: MainShell(deps: fakeDeps(FakeDashboard().handle, platform: AppPlatform.macos), config: config)));
    await t.pumpAndSettle();
    expect(find.byType(NavigationBar), findsNothing);
    final rail = find.byType(NavigationRail);
    expect(rail, findsOneWidget);
    for (final label in ['Today', 'Habits', 'Reading', 'Settings']) {
      expect(find.descendant(of: rail, matching: find.text(label)), findsOneWidget);
    }
  });

  testWidgets('a narrow window has the bottom bar, as on the phone', (t) async {
    await size(t, 600, 720);
    await t.pumpWidget(MaterialApp(home: MainShell(deps: fakeDeps(FakeDashboard().handle, platform: AppPlatform.macos), config: config)));
    await t.pumpAndSettle();
    expect(find.byType(NavigationRail), findsNothing);
    expect(find.byType(NavigationBar), findsOneWidget);
  });

  testWidgets('Habits at 1100 wide shows the first habit beside the list, and a click changes it in place', (t) async {
    await size(t, 1100, 720);
    final deps = fakeDeps(FakeDashboard().handle, platform: AppPlatform.macos);
    await deps.habits.refresh();
    await t.pumpWidget(MaterialApp(home: HabitsScreen(deps: deps)));
    await t.pumpAndSettle();
    final detail = find.byType(HabitDetailScreen);
    expect(detail, findsOneWidget);
    expect(t.widget<HabitDetailScreen>(detail).habit.name, 'Water');
    final nav = t.state<NavigatorState>(find.byType(Navigator));
    await t.tap(find.text('Steps').first);
    await t.pumpAndSettle();
    expect(t.widget<HabitDetailScreen>(find.byType(HabitDetailScreen)).habit.name, 'Steps');
    expect(nav.canPop(), isFalse, reason: 'no route was pushed');
  });

  testWidgets('Habits under 900 wide opens the detail as a page', (t) async {
    await size(t, 800, 720);
    final deps = fakeDeps(FakeDashboard().handle, platform: AppPlatform.macos);
    await deps.habits.refresh();
    await t.pumpWidget(MaterialApp(home: HabitsScreen(deps: deps)));
    await t.pumpAndSettle();
    expect(find.byType(HabitDetailScreen), findsNothing);
    await t.tap(find.text('Steps').first);
    await t.pumpAndSettle();
    expect(find.byType(HabitDetailScreen), findsOneWidget);
  });

  testWidgets('a wide Android window keeps the bottom bar (landscape phones are unchanged)', (t) async {
    await size(t, 1100, 720);
    await t.pumpWidget(MaterialApp(home: MainShell(deps: fakeDeps(FakeDashboard().handle), config: config)));
    await t.pumpAndSettle();
    expect(find.byType(NavigationRail), findsNothing);
    expect(find.byType(NavigationBar), findsOneWidget);
  });

  testWidgets('when something needs the user, the Mac window opens on the Sync screen', (t) async {
    await size(t, 1100, 720);
    final channel = FakeMacChannel();
    final deps = fakeDeps(FakeDashboard().handle, platform: AppPlatform.macos, mac: channel);
    await t.pumpWidget(MaterialApp(home: MainShell(deps: deps, config: config)));
    await t.pumpAndSettle();
    expect(find.byType(StatusScreen), findsNothing);
    await channel.showSync();
    await t.pumpAndSettle();
    expect(find.byType(StatusScreen), findsOneWidget);
  });
}

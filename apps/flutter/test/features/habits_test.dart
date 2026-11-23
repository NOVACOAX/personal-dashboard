import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/features/habits/habit_detail_screen.dart';
import 'package:personal_dashboard/features/habits/habits_screen.dart';
import 'package:personal_dashboard/features/habits/plants_screen.dart';
import 'package:personal_dashboard/habits/describe.dart';
import 'package:personal_dashboard/habits/models.dart';

import '../habits/fake_dashboard.dart';
import '../support/fakes.dart';

void main() {
  late FakeDashboard d;
  late AppDeps deps;

  Future<void> open(WidgetTester t, Widget w) async {
    await t.pumpWidget(MaterialApp(home: w));
    await t.pumpAndSettle();
  }

  Future<HabitCard> card(String name) async => (await deps.habits.current())!.habits.firstWhere((h) => h.name == name);

  setUp(() async {
    d = FakeDashboard();
    deps = fakeDeps(d.handle);
    await deps.habits.refresh();
  });

  testWidgets('the Habits tab lists every habit with its streak', (t) async {
    await open(t, HabitsScreen(deps: deps));
    expect(find.text('Habits'), findsOneWidget);
    for (final n in ['Water', 'Plants', 'Steps', 'Reading', 'Doom-scrolling', 'Stretch']) {
      expect(find.text(n), findsOneWidget);
    }
    expect(find.text('12 days · best 30'), findsOneWidget);
    expect(find.text('Mon, Wed, Fri · 0 days · best 30'), findsOneWidget);
    expect(find.text('New habit'), findsOneWidget);
    expect(find.text('Workouts appears here by itself once openGym has a plan.'), findsOneWidget);
  });

  testWidgets('the detail switches between the week view and the list view', (t) async {
    await open(t, HabitDetailScreen(deps: deps, habit: await card('Water')));
    expect(find.text('Current streak'), findsOneWidget);
    expect(find.text('16 Nov'), findsOneWidget); // the week rows
    await t.tap(find.text('List'));
    await t.pumpAndSettle();
    expect(find.text('Sun 22 Nov'), findsOneWidget);
    expect(find.text('2,250 of 2,000 ml'), findsOneWidget);
    expect(find.text('Missed'), findsOneWidget);
  });

  testWidgets('offline the detail says history needs a connection', (t) async {
    d.online = false;
    await t.pumpWidget(MaterialApp(home: HabitDetailScreen(deps: deps, habit: await card('Water'))));
    await t.pumpAndSettle();
    expect(find.text('History needs a connection'), findsOneWidget);
  });

  testWidgets('the goal sheet sends the new target from today', (t) async {
    await open(t, HabitDetailScreen(deps: deps, habit: await card('Water')));
    await t.tap(find.text('Change goal'));
    await t.pumpAndSettle();
    expect(find.text('Applies from today. Earlier days keep their goal.'), findsOneWidget);
    await t.enterText(find.widgetWithText(TextField, 'Every day'), '2500');
    d.online = false;
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    expect((await card('Water')).goal.target, 2500);
    expect(find.text('Goal 2,500 ml a day · glass 250 ml'), findsOneWidget);
    d.online = true;
    await deps.habits.sync();
    expect(d.requests, contains('PUT /api/habits/1/goal'));
  });

  testWidgets('the doom goal sheet says it changes the web limit too', (t) async {
    await open(t, HabitDetailScreen(deps: deps, habit: await card('Doom-scrolling')));
    await t.tap(find.text('Change goal'));
    await t.pumpAndSettle();
    expect(find.text('Also changes the limit on the web dashboard.'), findsOneWidget);
  });

  testWidgets('a new own habit on Mon, Wed and Fri appears in the list at once', (t) async {
    await open(t, HabitsScreen(deps: deps));
    d.online = false;
    await t.tap(find.text('New habit'));
    await t.pumpAndSettle();
    await t.enterText(find.widgetWithText(TextField, 'Name'), 'Journal');
    await t.tap(find.text('On these days'));
    await t.pumpAndSettle();
    for (final day in ['Mon', 'Wed', 'Fri']) {
      await t.tap(find.text(day));
    }
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    expect(find.text('Journal'), findsOneWidget);
    expect((await card('Journal')).schedule, {'type': 'weekdays', 'days': [1, 3, 5]});
  });

  testWidgets('built-in habits have no Delete; own habits do, behind a confirm', (t) async {
    await open(t, HabitDetailScreen(deps: deps, habit: await card('Water')));
    expect(find.byTooltip('Edit habit'), findsNothing);
    await t.pumpWidget(MaterialApp(home: HabitDetailScreen(deps: deps, habit: await card('Stretch'))));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Edit habit'));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Delete habit'), 200, scrollable: find.byType(Scrollable).last);
    await t.tap(find.text('Delete habit'));
    await t.pumpAndSettle();
    expect(find.text('Delete Stretch?'), findsOneWidget);
    await t.tap(find.text('Delete'));
    await t.pumpAndSettle();
    expect(d.requests, contains('DELETE /api/habits/6'));
  });

  testWidgets('adding a plant shows it as due today', (t) async {
    await open(t, PlantsScreen(deps: deps));
    expect(find.text('Water all (2 due)'), findsOneWidget);
    expect(find.text('2 days late'), findsOneWidget);
    d.online = false;
    await t.tap(find.text('Add plant'));
    await t.pumpAndSettle();
    await t.enterText(find.widgetWithText(TextField, 'Name'), 'Mint');
    await t.enterText(find.widgetWithText(TextField, 'Water every'), '3');
    await t.tap(find.text('Add'));
    await t.pumpAndSettle();
    expect(find.text('Mint'), findsOneWidget);
    expect(find.text('Due today'), findsNWidgets(2));
    expect(find.text('Water all (3 due)'), findsOneWidget);
  });

  testWidgets('tapping a day in the week view shows what happened that day', (t) async {
    await open(t, HabitDetailScreen(deps: deps, habit: await card('Water')));
    await t.tap(find.byKey(const ValueKey('day-2026-11-16')));
    await t.pumpAndSettle();
    expect(find.text('Mon 16 Nov'), findsOneWidget);
    expect(find.text('2,000 of 2,000 ml · Met'), findsOneWidget);
    expect(find.text('08:10 · 250 ml'), findsOneWidget);
    expect(find.text('12:40 · 500 ml'), findsOneWidget);
  });

  testWidgets('a day in the list view opens the same dialog; a quiet day says so', (t) async {
    await open(t, HabitDetailScreen(deps: deps, habit: await card('Water')));
    await t.tap(find.text('List'));
    await t.pumpAndSettle();
    await t.tap(find.text('Tue 17 Nov'));
    await t.pumpAndSettle();
    expect(find.text('Nothing logged that day'), findsOneWidget);
  });

  testWidgets('Plants has its calendar too, and its plant list one tap away', (t) async {
    await open(t, HabitsScreen(deps: deps));
    await t.tap(find.text('Plants'));
    await t.pumpAndSettle();
    expect(find.text('Current streak'), findsOneWidget);
    expect(find.text('A day counts when no plant is overdue.'), findsOneWidget);
    await t.tap(find.byKey(const ValueKey('day-2026-11-22')));
    await t.pumpAndSettle();
    expect(find.text('Basil'), findsOneWidget);
    await t.tap(find.text('Close'));
    await t.pumpAndSettle();
    await t.tap(find.text('Your plants'));
    await t.pumpAndSettle();
    expect(find.text('Water all (2 due)'), findsOneWidget);
  });

  testWidgets('one day of streak says "day", and Plants\' ring is full once every plant is watered', (t) async {
    await deps.habits.waterPlants();
    await deps.habits.syncing;
    final plants = await card('Plants');
    await open(t, HabitDetailScreen(deps: deps, habit: plants));
    final ring = t.widget<CircularProgressIndicator>(find.byType(CircularProgressIndicator).first);
    expect(ring.value, 1);
    expect(streakUnitText(1, 'days'), 'day');
    expect(streakUnitText(3, 'days'), 'days');
    expect(streakUnitText(1, 'weeks'), 'week');
  });
}

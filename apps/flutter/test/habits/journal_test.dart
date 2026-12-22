import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/data_colors.dart';
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/features/habits/habit_detail_screen.dart';
import 'package:personal_dashboard/features/habits/habits_screen.dart';
import 'package:personal_dashboard/habits/describe.dart';
import 'package:personal_dashboard/habits/look.dart';
import 'package:personal_dashboard/habits/models.dart';

import '../support/fakes.dart';
import 'fake_dashboard.dart';

void main() {
  late FakeDashboard d;
  late AppDeps deps;

  setUp(() async {
    d = FakeDashboard()..journal = true;
    deps = fakeDeps(d.handle);
    await deps.habits.refresh();
  });

  Future<HabitCard> journaling() async => (await deps.habits.current())!.habits.firstWhere((h) => h.kind == 'journal');

  testWidgets('Journaling is listed, done for today, with its streak', (t) async {
    await t.pumpWidget(MaterialApp(home: HabitsScreen(deps: deps)));
    await t.pumpAndSettle();
    expect(find.text('Journaling'), findsOneWidget);
    expect(find.text('3 days · best 30'), findsOneWidget);
  });

  testWidgets('its detail explains what counts, has no goal to change, and counts entries per day', (t) async {
    final h = await journaling();
    await t.pumpWidget(MaterialApp(home: HabitDetailScreen(deps: deps, habit: h)));
    await t.pumpAndSettle();
    expect(find.text(journalDescription), findsOneWidget);
    expect(find.text('Change goal'), findsNothing);
    expect(dayValueText(h, const HabitDay('2026-11-22', 2, 1, DayStatus.met)), '2 entries');
    expect(dayValueText(h, const HabitDay('2026-11-21', 1, 1, DayStatus.met)), '1 entry');
  });

  testWidgets('its colour is the dashboard\'s journal colour', (t) async {
    final h = await journaling();
    late Color c;
    await t.pumpWidget(MaterialApp(
      theme: ThemeData(extensions: const [DataColors.light]),
      home: Builder(builder: (context) {
        c = habitColor(context, h);
        return const SizedBox();
      }),
    ));
    expect(c, DataColors.light.journal);
    expect(DataColors.light.journal, const Color(0xFF8B5A3C));
    expect(DataColors.dark.journal, const Color(0xFFC99A7B));
  });
}

import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../habits/describe.dart';
import '../../habits/look.dart';
import '../../habits/models.dart';
import '../../habits/overlay.dart';
import 'habit_detail_screen.dart';
import 'habit_editor_screen.dart';
import 'plants_screen.dart';
import 'status_mark.dart';

/// Opens a habit's detail (Plants: the plant list).
void openHabit(BuildContext context, AppDeps deps, HabitCard habit) {
  if (habit.kind == 'plants') return openPlants(context, deps);
  unawaited(Navigator.of(context).push(MaterialPageRoute(builder: (_) => HabitDetailScreen(deps: deps, habit: habit))));
}

void openPlants(BuildContext context, AppDeps deps) => unawaited(Navigator.of(context).push(MaterialPageRoute(builder: (_) => PlantsScreen(deps: deps))));

/// The Habits tab: every habit with its streak and this week's seven days; "New habit" adds your own.
class HabitsScreen extends StatelessWidget {
  const HabitsScreen({super.key, required this.deps});
  final AppDeps deps;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'new-habit',
        onPressed: () => Navigator.of(context).push(MaterialPageRoute(fullscreenDialog: true, builder: (_) => HabitEditorScreen(deps: deps))),
        icon: const Icon(Icons.add),
        label: const Text('New habit'),
      ),
      body: SafeArea(
        child: StreamBuilder<HabitsToday?>(
          stream: deps.habits.view(),
          builder: (context, snap) {
            final v = snap.data;
            final today = v == null ? null : weekdayOf(v.date);
            return ListView(padding: const EdgeInsets.fromLTRB(16, 20, 16, 96), children: [
              Text('Habits', style: t.textTheme.headlineLarge),
              const SizedBox(height: 12),
              if (v == null)
                Text('Your habits show here once the phone has reached the dashboard.', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant))
              else
                Card.filled(
                  margin: EdgeInsets.zero,
                  color: s.surfaceContainerLow,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  clipBehavior: Clip.antiAlias,
                  child: Column(children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                      child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                        for (final l in ['M', 'T', 'W', 'T', 'F', 'S', 'S'])
                          SizedBox(width: 15, child: Text(l, textAlign: TextAlign.center, style: t.textTheme.labelSmall?.copyWith(color: s.onSurfaceVariant))),
                      ]),
                    ),
                    for (final (i, h) in v.habits.indexed) ...[
                      if (i > 0) Divider(height: 1, color: s.outlineVariant.withValues(alpha: .55)),
                      _HabitLine(habit: h, today: today!, plants: v.plants.length, onTap: () => openHabit(context, deps, h)),
                    ],
                  ]),
                ),
              if (v != null && v.byKey('workouts') == null)
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 12, 4, 0),
                  child: Text('Workouts appears here by itself once openGym has a plan.', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
                ),
            ]);
          },
        ),
      ),
    );
  }
}

class _HabitLine extends StatelessWidget {
  const _HabitLine({required this.habit, required this.today, required this.plants, required this.onTap});
  final HabitCard habit;
  final int today;
  final int plants;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final color = habitColor(context, habit);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
        child: Row(children: [
          CircleAvatar(radius: 20, backgroundColor: color.withValues(alpha: .16), child: Icon(habitIcon(habit.icon), color: color, size: 20)),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(habit.name, style: t.textTheme.bodyLarge),
              Text(habitSubtitle(habit, plants: plants), style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
            ]),
          ),
          Row(children: [
            for (var d = 1; d <= 7; d++)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 2.5),
                child: StatusMark(status: habit.week.length == 7 ? habit.week[d - 1] : DayStatus.notDue, color: color, future: d > today),
              ),
          ]),
        ]),
      ),
    );
  }
}

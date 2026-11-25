import 'dart:convert';

import '../habits/models.dart';
import '../mac/day_extras.dart';

/// What the home-screen widgets (Android and iPhone) show, as the flat keys they read (`HomeWidget.saveWidgetData`), from the
/// app's view of today (the dashboard's answer plus taps still waiting). Times are strings of epoch milliseconds,
/// so the widgets read them the same whatever their size.
Map<String, Object> widgetData(HabitsToday? v, DateTime now, {(int, String)? lastBook, String? coverFile}) {
  final water = v?.byKey('water');
  final reading = v?.byKey('reading');
  final glass = v?.glassMl ?? 250;
  final plants = v?.plants ?? const <PlantRow>[];
  final due = plants.where((p) => p.dueInDays <= 0).toList();
  final timer = v?.timer;
  final state = timer == null
      ? 'idle'
      : timer.needsPage
          ? 'needsPage'
          : timer.pausedAt != null
              ? 'paused'
              : 'running';
  return {
    'water.glasses': water == null ? 0 : (water.value / glass).round(),
    'water.goalGlasses': water == null ? 8 : (water.goal.target / glass).round(),
    'water.pending': water?.pending ?? false,
    // The iPhone lock screen's line ("Reading 12 of 20 min").
    'reading.minutes': reading == null ? 0 : reading.value.round(),
    'reading.goalMinutes': reading == null ? 20 : reading.goal.target.round(),
    'plants.due': due.length,
    'plants.next': plants.isEmpty ? 'No plants yet' : due.isEmpty ? 'All watered' : due.take(2).map((p) => p.name).join(', '),
    'plants.any': plants.isNotEmpty,
    'timer.state': state,
    'timer.book': timer?.title ?? lastBook?.$2 ?? '',
    'timer.hasBook': timer != null || lastBook != null,
    // The cover as a file on the phone (fetched by the app), or '' for the plain book tile.
    'timer.cover': coverFile ?? '',
    'timer.startedAtMs': timer == null ? '0' : '${timer.startedAt.millisecondsSinceEpoch}',
    'timer.elapsedMs': timer == null ? '0' : '${timer.elapsed(now).inMilliseconds}',
    'updatedAt': now.toUtc().toIso8601String(),
  };
}

/// What the Mac's desktop widgets show: the phones' keys (Water, Plants and Book timer share their code) plus the
/// Mac-only widgets' (Today, Streaks, Screen time, Steps, Day strip). Lists go as JSON strings. Without [x] (the
/// dashboard not reached yet) the extras' keys are left out, so a widget says "not yet" instead of showing zeros.
Map<String, Object> macWidgetData(HabitsToday? v, DayExtras? x, DateTime now, {(int, String)? lastBook, String? coverFile}) {
  final data = widgetData(v, now, lastBook: lastBook, coverFile: coverFile);
  data['today.habits'] = jsonEncode([
    for (final h in v?.habits ?? const <HabitCard>[])
      {
        'name': h.name,
        'icon': h.icon,
        'key': h.key,
        'progressText': h.progressText,
        'value': h.value,
        'goal': h.goal.target,
        'status': h.status.name,
        'streak': h.streak.current,
        'week': [for (final d in h.week) d.name],
      },
  ]);
  if (x == null) return data;
  final screen = x.tile('screen'), doom = x.tile('doom'), steps = x.tile('steps');
  data['screen.totalMin'] = (screen?.minutes ?? 0).round();
  data['screen.doomMin'] = (doom?.minutes ?? (x.doom.appMinutes + x.doom.webMinutes)).round();
  data['screen.limitMin'] = x.doom.limitMin;
  data['screen.top'] = jsonEncode([for (final a in x.topApps.take(3)) {'name': a.name, 'minutes': a.minutes, 'doom': a.doom}]);
  data['steps.today'] = (steps?.count ?? 0).round();
  data['steps.goal'] = (v?.byKey('steps')?.goal.target ?? 8000).round();
  data['steps.byHour'] = jsonEncode(x.stepsByHour);
  data['strip'] = jsonEncode([for (final p in x.strip) {'lane': p.lane, 'startMin': p.startMin, 'endMin': p.endMin}]);
  data['extras.updatedAt'] = x.fetchedAt.toUtc().toIso8601String();
  return data;
}

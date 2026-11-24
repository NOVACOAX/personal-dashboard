import '../habits/models.dart';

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

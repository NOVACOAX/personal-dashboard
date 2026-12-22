import 'package:personal_dashboard/core/outbox.dart';
import 'package:personal_dashboard/habits/models.dart';

/// A `/api/habits/today` answer like the dashboard's (Monday 23 November 2026).
Map<String, dynamic> todayJson({
  num water = 1000,
  List<String> waterIds = const ['s1', 's2', 's3', 's4'],
  num steps = 6214,
  num doom = 42,
  bool stretchDone = false,
  List<String>? stretchIds,
  List<Map<String, dynamic>>? plants,
  Map<String, dynamic>? timer,
  String date = '2026-11-23',
  bool journal = false,
}) {
  final plantList = plants ??
      [
        {'id': 11, 'name': 'Basil', 'everyDays': 2, 'lastWatered': '2026-11-19', 'dueInDays': -2},
        {'id': 12, 'name': 'Fern', 'everyDays': 3, 'lastWatered': '2026-11-20', 'dueInDays': 0},
        {'id': 13, 'name': 'Monstera', 'everyDays': 7, 'lastWatered': '2026-11-19', 'dueInDays': 3},
      ];
  final due = plantList.where((p) => (p['dueInDays'] as num) <= 0).length;
  return {
      'date': date,
      'glassMl': 250,
      'habits': [
        card(1, 'water', 'water', 'Water', 'water_drop', water, 2000, 'ml', water >= 2000 ? 'met' : 'open', '${(water / 250).round()} of 8 glasses', waterIds, streak: 12),
        card(2, 'plants', 'plants', 'Plants', 'potted_plant', 0, 1, 'times', due > 0 ? 'open' : 'met', due == 0 ? 'All watered' : '$due plant${due == 1 ? '' : 's'} due', const [], streak: 4),
        card(3, 'steps', 'steps', 'Steps', 'directions_walk', steps, 8000, 'steps', 'open', '6,214 of 8,000', const []),
        card(4, 'reading', 'reading', 'Reading', 'menu_book', 12, 20, 'min', 'open', '12 of 20 min', const []),
        card(5, 'doom', 'doom', 'Doom-scrolling', 'swipe_vertical', doom, 60, 'min', 'open', '42m of 1h', const []),
        card(6, null, 'custom', 'Stretch', 'self_improvement', stretchDone ? 1 : 0, 1, 'times', stretchDone ? 'met' : 'open', stretchDone ? 'Done' : 'Mon, Wed, Fri', stretchDone ? (stretchIds ?? ['t1']) : const [],
            schedule: {'type': 'weekdays', 'days': [1, 3, 5]}),
        if (journal) card(7, 'journal', 'journal', 'Journaling', 'edit_note', 2, 1, 'times', 'met', 'Done', const [], streak: 3),
      ],
      'plants': plantList,
      'timer': timer,
    };
}

Map<String, dynamic> card(int id, String? key, String kind, String name, String icon, num value, num target, String unit, String status, String progress, List<String> ids,
        {int streak = 0, Map<String, dynamic> schedule = const {'type': 'daily'}}) =>
    {
      'id': id,
      'key': key,
      'kind': kind,
      'name': name,
      'icon': icon,
      'schedule': schedule,
      'goal': {'target': target, 'unit': unit},
      'value': value,
      'status': status,
      'progressText': progress,
      'streak': {'current': streak, 'best': 30, 'unit': 'days'},
      'week': ['open', 'notDue', 'notDue', 'notDue', 'notDue', 'notDue', 'notDue'],
      'todayLogIds': ids,
    };

HabitsToday today({num water = 1000, Map<String, dynamic>? timer, bool stretchDone = false, String date = '2026-11-23'}) =>
    HabitsToday.fromJson(todayJson(water: water, timer: timer, stretchDone: stretchDone, date: date));

final now = DateTime(2026, 11, 23, 10, 44);
String atIso(DateTime t) => t.toUtc().toIso8601String();

PendingItem item(String id, String path, Map<String, dynamic> body, {String method = 'POST', DateTime? at}) => PendingItem(
      clientId: id,
      method: method,
      path: path,
      body: {'at': atIso(at ?? now), ...body, 'clientId': id},
      createdAt: at ?? now,
    );

PendingItem glassItem(String id, {DateTime? at}) => item(id, '/api/habits/logs', {'habitKey': 'water', 'amount': 250, 'utcOffsetMin': 180}, at: at);

HabitCard cardOf(HabitsToday v, String name) => v.habits.firstWhere((h) => h.name == name);

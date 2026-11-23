import '../app/format.dart';
import '../core/outbox.dart';
import 'models.dart';
import 'texts.dart';

/// YYYY-MM-DD of a moment in the phone's time.
String ymd(DateTime t) {
  final l = t.toLocal();
  return '${l.year}-${two(l.month)}-${two(l.day)}';
}

DateTime _day(String d) => DateTime.utc(int.parse(d.substring(0, 4)), int.parse(d.substring(5, 7)), int.parse(d.substring(8, 10)));
int daysBetween(String a, String b) => _day(b).difference(_day(a)).inDays;
String addDays(String d, int n) => ymd(DateTime(int.parse(d.substring(0, 4)), int.parse(d.substring(5, 7)), int.parse(d.substring(8, 10)) + n, 12));

/// 1 = Monday … 7 = Sunday.
int weekdayOf(String d) => _day(d).weekday;

final _perWeekText = RegExp(r'^(\d+) of (\d+) this week$');

/// The phone's view of today: the dashboard's last answer, moved to today if it is from an earlier day, with the
/// taps still waiting to send shown on top (spec §7.2). Pure: the same cache and queue always give the same view.
/// The phone never works out a streak; a habit met by queued taps shows as met, its streak as cached.
HabitsToday applyPending(HabitsToday cached, List<PendingItem> pending, DateTime now) {
  final today = ymd(now);
  var v = cached.date == today ? cached : rollover(cached, today);
  for (final item in pending) {
    v = _apply(v, item, today);
  }
  return v;
}

/// A cached day carried over to `today` (opened offline the next morning): today's counts start at 0, plants come
/// due by the days passed, and the rest stays as last known until the dashboard answers.
HabitsToday rollover(HabitsToday c, String today) {
  final passed = daysBetween(c.date, today);
  if (passed <= 0) return c;
  final sameWeek = passed < 7 && weekdayOf(today) > weekdayOf(c.date);
  final plants = [for (final p in c.plants) p.copyWith(dueInDays: p.dueInDays - passed)];
  final v = c.copyWith(date: today, plants: plants);
  return v.copyWith(habits: [
    for (final h in c.habits)
      _rescore(
        h.copyWith(
          value: 0,
          todayLogIds: const [],
          week: sameWeek ? h.week : List.filled(7, DayStatus.notDue),
          progressText: h.perWeek && !sameWeek ? '0 of ${h.goal.target.round()} this week' : null,
        ),
        v,
        today,
        fresh: true,
      ),
  ]);
}

HabitsToday _apply(HabitsToday v, PendingItem item, String today) {
  // A sent item is shown until a refresh has it, but it no longer waits to send.
  final mark = !item.sent;
  final b = item.body;
  final at = b['at'] is String ? DateTime.tryParse(b['at'] as String) : null;
  final onToday = at == null || ymd(at) == today;
  final path = item.path;
  final seg = path.split('/').where((s) => s.isNotEmpty).toList(); // ['api', 'habits', '3', 'goal']

  if (item.method == 'POST' && path == '/api/habits/logs') {
    if (!onToday) return v;
    final card = b['habitKey'] != null ? v.byKey(b['habitKey'] as String) : _byId(v, b['habitId']);
    if (card == null) return v;
    if (card.kind == 'plants') return _waterPlants(v, (b['plantIds'] as List?)?.map((e) => (e as num).toInt()).toList(), today, mark);
    if (card.todayLogIds.contains(item.clientId)) return v;
    final add = card.kind == 'water' ? (b['amount'] as num?) ?? v.glassMl : 1;
    return _replace(v, card.copyWith(value: card.value + add, todayLogIds: [...card.todayLogIds, item.clientId]), today, perWeekDelta: 1, mark: mark);
  }
  if (item.method == 'POST' && path == '/api/habits/logs/undo') {
    final target = b['target'];
    for (final card in v.habits) {
      if (!card.todayLogIds.contains(target)) continue;
      final less = card.kind == 'water' ? v.glassMl : 1;
      return _replace(v, card.copyWith(value: card.value - less, todayLogIds: [...card.todayLogIds]..remove(target)), today, perWeekDelta: -1, mark: mark);
    }
    return v;
  }
  if (seg.length == 4 && seg[1] == 'habits' && seg[3] == 'goal' && item.method == 'PUT') {
    final card = _byId(v, seg[2]);
    if (card == null) return v;
    final glass = (b['glassMl'] as num?)?.toInt() ?? v.glassMl;
    final v2 = v.copyWith(glassMl: glass);
    return _replace(v2, card.copyWith(goal: Goal(b['target'] as num, card.goal.unit), schedule: card.perWeek ? {'type': 'perWeek', 'n': b['target']} : null), today, mark: mark);
  }
  if (item.method == 'POST' && path == '/api/habits') {
    final schedule = Map<String, dynamic>.from(b['schedule'] as Map);
    final target = schedule['type'] == 'perWeek' ? schedule['n'] as num : (b['target'] as num?) ?? 1;
    final id = -1 - v.habits.where((h) => h.id < 0).length;
    final card = HabitCard(
      id: id,
      key: null,
      kind: 'custom',
      name: b['name'] as String,
      icon: b['icon'] as String,
      schedule: schedule,
      goal: Goal(target, 'times'),
      value: 0,
      status: DayStatus.notDue,
      progressText: schedule['type'] == 'perWeek' ? '0 of ${target.round()} this week' : '',
      streak: Streak(0, 0, schedule['type'] == 'perWeek' ? 'weeks' : 'days'),
      week: List.filled(7, DayStatus.notDue),
      todayLogIds: const [],
      pending: true,
    );
    return v.copyWith(habits: [...v.habits, _rescore(card, v, today, fresh: true)]);
  }
  if (seg.length == 3 && seg[1] == 'habits') {
    final card = _byId(v, seg[2]);
    if (card == null) return v;
    if (item.method == 'DELETE') return v.copyWith(habits: [for (final h in v.habits) if (h.id != card.id) h]);
    if (item.method == 'PATCH') {
      final s = b['schedule'] == null ? null : Map<String, dynamic>.from(b['schedule'] as Map);
      return _replace(v, card.copyWith(name: b['name'] as String?, icon: b['icon'] as String?, schedule: s), today, mark: mark);
    }
  }
  if (item.method == 'POST' && path == '/api/plants') {
    final id = -1 - v.plants.where((p) => p.id < 0).length;
    final plant = PlantRow(id: id, name: b['name'] as String, everyDays: (b['everyDays'] as num).toInt(), lastWatered: null, dueInDays: 0, pending: true);
    return _plantsChanged(v.copyWith(plants: [...v.plants, plant]), today);
  }
  if (seg.length == 3 && seg[1] == 'plants') {
    final id = int.tryParse(seg[2]);
    if (item.method == 'DELETE') return _plantsChanged(v.copyWith(plants: [for (final p in v.plants) if (p.id != id) p]), today);
    if (item.method == 'PATCH') {
      return _plantsChanged(
        v.copyWith(plants: [
          for (final p in v.plants)
            if (p.id != id)
              p
            else
              _replan(p.copyWith(name: b['name'] as String?, everyDays: (b['everyDays'] as num?)?.toInt(), pending: true), today),
        ]),
        today,
      );
    }
  }
  return _applyTimer(v, item, mark);
}

/// Pauses longer than this end the session (the dashboard's `PAUSE_ENDS_SESSION_MS`).
const pauseEndsSession = Duration(minutes: 10);

/// Timer actions the phone queued, on top of the cached timer, with the phone's times. A start while a timer is
/// already known to run changes nothing: the dashboard will refuse it and the running timer wins.
HabitsToday _applyTimer(HabitsToday v, PendingItem item, bool mark) {
  if (!item.path.startsWith('/api/reading/timer') || item.method != 'POST') return v;
  final b = item.body;
  final at = DateTime.tryParse(b['at'] as String? ?? '')?.toUtc();
  if (at == null) return v;
  var t = v.timer;
  // A pause, resume or stop made for another book's timer: the dashboard refuses it, and so does the view.
  if (item.path != '/api/reading/timer' && t != null && b['bookId'] != null && b['bookId'] != t.bookId) return v;
  switch (item.path) {
    case '/api/reading/timer':
      if (t != null) return v;
      return v.copyWith(
        timer: TimerState(bookId: (b['bookId'] as num).toInt(), title: (b['title'] as String?) ?? 'Book', startedAt: at, startPage: (b['startPage'] as num?)?.toInt() ?? 0, pages: (b['pages'] as num?)?.toInt(), cover: b['cover'] as String?, pending: mark),
      );
    case '/api/reading/timer/pause':
      if (t == null || t.pausedAt != null) return v;
      return v.copyWith(timer: t.copyWith(pausedAt: at, pending: mark || t.pending));
    case '/api/reading/timer/resume':
      if (t == null || t.pausedAt == null) return v;
      final paused = at.difference(t.pausedAt!);
      if (paused <= pauseEndsSession) {
        return v.copyWith(timer: t.copyWith(startedAt: t.startedAt.add(paused), clearPause: true, needsPage: false, pending: mark || t.pending));
      }
      final page = (b['endPage'] as num?)?.toInt();
      if (page == null) return v;
      return v.copyWith(timer: TimerState(bookId: t.bookId, title: t.title, startedAt: at, startPage: page, pages: t.pages, cover: t.cover, pending: mark));
    case '/api/reading/timer/stop':
      if (t == null) return v;
      if (b['endPage'] != null) return v.copyWith(clearTimer: true);
      return v.copyWith(timer: t.copyWith(pausedAt: t.pausedAt ?? at, needsPage: true, pending: mark || t.pending));
  }
  return v;
}

HabitCard? _byId(HabitsToday v, Object? id) {
  final n = id is num ? id.toInt() : int.tryParse('$id');
  return v.habits.where((h) => h.id == n).firstOrNull;
}

PlantRow _replan(PlantRow p, String today) =>
    p.lastWatered == null ? p : p.copyWith(dueInDays: daysBetween(today, addDays(p.lastWatered!, p.everyDays)));

HabitsToday _waterPlants(HabitsToday v, List<int>? ids, String today, bool mark) {
  final due = v.plants.where((p) => p.dueInDays <= 0).map((p) => p.id).toList();
  final which = (ids != null && ids.isNotEmpty) ? ids : (due.isNotEmpty ? due : v.plants.map((p) => p.id).toList());
  return _plantsChanged(
    v.copyWith(plants: [for (final p in v.plants) which.contains(p.id) ? p.copyWith(lastWatered: today, dueInDays: p.everyDays, pending: mark || p.pending) : p]),
    today,
    mark: mark,
  );
}

HabitsToday _plantsChanged(HabitsToday v, String today, {bool mark = true}) {
  final card = v.byKey('plants');
  if (card == null) return v;
  return _replace(v, card, today, mark: mark);
}

HabitsToday _replace(HabitsToday v, HabitCard card, String today, {int perWeekDelta = 0, bool mark = true}) {
  var c = card;
  if (c.perWeek && perWeekDelta != 0) {
    final m = _perWeekText.firstMatch(c.progressText);
    if (m != null) c = c.copyWith(progressText: '${int.parse(m[1]!) + perWeekDelta} of ${m[2]} this week');
  }
  final scored = _rescore(c.copyWith(pending: mark || c.pending), v, today);
  return v.copyWith(habits: [for (final h in v.habits) h.id == card.id ? scored : h]);
}

/// Today's status and progress line of a card after the phone changed its value or goal. `fresh`: a new day.
HabitCard _rescore(HabitCard c, HabitsToday v, String today, {bool fresh = false}) {
  final goal = c.goal.target;
  final wd = weekdayOf(today);
  DayStatus status;
  String text;
  switch (c.kind) {
    case 'water':
      status = c.value >= goal ? DayStatus.met : DayStatus.open;
      text = waterText(c.value, goal, v.glassMl);
    case 'steps':
      status = c.value >= goal ? DayStatus.met : DayStatus.open;
      text = stepsText(c.value, goal);
    case 'reading':
      status = c.value >= goal ? DayStatus.met : DayStatus.open;
      text = readingText(c.value, goal);
    case 'doom':
      status = c.value > goal ? DayStatus.missed : DayStatus.open;
      text = doomText(c.value, goal);
    case 'plants':
      final due = v.plants.where((p) => p.dueInDays <= 0).length;
      status = due > 0 ? DayStatus.open : v.plants.any((p) => p.lastWatered == today) ? DayStatus.met : DayStatus.notDue;
      text = plantsText(due, any: v.plants.isNotEmpty);
    case 'workouts':
      final due = dueOnWeekday(c.schedule, wd);
      status = !fresh && c.status == DayStatus.met ? DayStatus.met : due ? DayStatus.open : DayStatus.notDue;
      text = status == DayStatus.met ? 'Done' : due ? 'Planned today' : 'Rest day';
    default:
      if (c.perWeek) {
        final m = _perWeekText.firstMatch(c.progressText);
        final done = m != null && int.parse(m[1]!) >= int.parse(m[2]!);
        status = c.value >= 1 || done ? DayStatus.met : DayStatus.open;
        text = c.progressText;
      } else {
        status = c.value >= goal ? DayStatus.met : dueOnWeekday(c.schedule, wd) ? DayStatus.open : DayStatus.notDue;
        text = status == DayStatus.met ? 'Done' : scheduleText(c.schedule);
      }
  }
  final week = [...c.week];
  if (week.length == 7) week[wd - 1] = status;
  return c.copyWith(status: status, progressText: text, week: week);
}

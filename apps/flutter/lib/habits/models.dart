/// The dashboard's `/api/habits/today` answer (`dashboard/shared/types/habits.ts`), parsed. The dashboard keeps the
/// score; the phone shows this plus its own taps still waiting to send (`overlay.dart`).
enum DayStatus {
  met,
  missed,
  notDue,
  open;

  static DayStatus parse(Object? s) => values.firstWhere((v) => v.name == s, orElse: () => DayStatus.notDue);
}

class Goal {
  const Goal(this.target, this.unit);
  final num target;

  /// 'ml' | 'steps' | 'min' | 'times'
  final String unit;
  Map<String, dynamic> toJson() => {'target': target, 'unit': unit};
}

class Streak {
  const Streak(this.current, this.best, this.unit);
  final int current, best;

  /// 'days' | 'weeks'
  final String unit;
  Map<String, dynamic> toJson() => {'current': current, 'best': best, 'unit': unit};
}

class HabitCard {
  const HabitCard({
    required this.id,
    required this.key,
    required this.kind,
    required this.name,
    required this.icon,
    required this.schedule,
    required this.goal,
    required this.value,
    required this.status,
    required this.progressText,
    required this.streak,
    required this.week,
    required this.todayLogIds,
    this.pending = false,
  });

  /// Negative for an own habit made on the phone and not yet sent.
  final int id;

  /// The built-in's key ('water', 'plants', 'steps', 'reading', 'doom', 'workouts', 'journal'), null for own habits.
  final String? key;
  final String kind, name, icon;
  final Map<String, dynamic> schedule;
  final Goal goal;
  final num value;
  final DayStatus status;
  final String progressText;
  final Streak streak;

  /// Monday to Sunday of this week.
  final List<DayStatus> week;
  final List<String> todayLogIds;

  /// Has taps on the phone the dashboard hasn't confirmed yet ("waiting to send").
  final bool pending;

  bool get isCustom => kind == 'custom';
  bool get perWeek => schedule['type'] == 'perWeek';

  HabitCard copyWith({String? name, String? icon, Map<String, dynamic>? schedule, Goal? goal, num? value, DayStatus? status, String? progressText, List<DayStatus>? week, List<String>? todayLogIds, bool? pending}) =>
      HabitCard(
        id: id,
        key: key,
        kind: kind,
        name: name ?? this.name,
        icon: icon ?? this.icon,
        schedule: schedule ?? this.schedule,
        goal: goal ?? this.goal,
        value: value ?? this.value,
        status: status ?? this.status,
        progressText: progressText ?? this.progressText,
        streak: streak,
        week: week ?? this.week,
        todayLogIds: todayLogIds ?? this.todayLogIds,
        pending: pending ?? this.pending,
      );

  static HabitCard fromJson(Map<String, dynamic> j) {
    final g = j['goal'] as Map<String, dynamic>;
    final s = j['streak'] as Map<String, dynamic>;
    return HabitCard(
      id: (j['id'] as num).toInt(),
      key: j['key'] as String?,
      kind: j['kind'] as String,
      name: j['name'] as String,
      icon: j['icon'] as String,
      schedule: Map<String, dynamic>.from(j['schedule'] as Map),
      goal: Goal(g['target'] as num, g['unit'] as String),
      value: j['value'] as num,
      status: DayStatus.parse(j['status']),
      progressText: j['progressText'] as String,
      streak: Streak((s['current'] as num).toInt(), (s['best'] as num).toInt(), s['unit'] as String),
      week: [for (final w in j['week'] as List) DayStatus.parse(w)],
      todayLogIds: [for (final i in j['todayLogIds'] as List) i as String],
      pending: j['pending'] == true,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'key': key,
        'kind': kind,
        'name': name,
        'icon': icon,
        'schedule': schedule,
        'goal': goal.toJson(),
        'value': value,
        'status': status.name,
        'progressText': progressText,
        'streak': streak.toJson(),
        'week': [for (final w in week) w.name],
        'todayLogIds': todayLogIds,
        if (pending) 'pending': true,
      };
}

class PlantRow {
  const PlantRow({required this.id, required this.name, required this.everyDays, required this.lastWatered, required this.dueInDays, this.pending = false});

  /// Negative for a plant added on the phone and not yet sent.
  final int id;
  final String name;
  final int everyDays;

  /// YYYY-MM-DD, or null when never watered.
  final String? lastWatered;

  /// 0 = due today, negative = that many days late.
  final int dueInDays;
  final bool pending;

  PlantRow copyWith({String? name, int? everyDays, String? lastWatered, int? dueInDays, bool? pending}) => PlantRow(
        id: id,
        name: name ?? this.name,
        everyDays: everyDays ?? this.everyDays,
        lastWatered: lastWatered ?? this.lastWatered,
        dueInDays: dueInDays ?? this.dueInDays,
        pending: pending ?? this.pending,
      );

  static PlantRow fromJson(Map<String, dynamic> j) => PlantRow(
        id: (j['id'] as num).toInt(),
        name: j['name'] as String,
        everyDays: (j['everyDays'] as num).toInt(),
        lastWatered: j['lastWatered'] as String?,
        dueInDays: (j['dueInDays'] as num).toInt(),
        pending: j['pending'] == true,
      );

  Map<String, dynamic> toJson() =>
      {'id': id, 'name': name, 'everyDays': everyDays, 'lastWatered': lastWatered, 'dueInDays': dueInDays, if (pending) 'pending': true};
}

/// The one paper-book timer. Elapsed = (pausedAt ?? now) − startedAt: a short pause moves `startedAt` later.
class TimerState {
  const TimerState({required this.bookId, required this.title, required this.startedAt, required this.startPage, this.pages, this.cover, this.pausedAt, this.needsPage = false, this.pending = false});

  /// `/api/images/…` path of the book's cover, or null.
  final String? cover;
  final int bookId;
  final String title;
  final DateTime startedAt;
  final int startPage;

  /// The book's page count, when known: the page reached can't be past it.
  final int? pages;
  final DateTime? pausedAt;

  /// Stopped without a page: waiting for the page reached.
  final bool needsPage;
  final bool pending;

  bool get running => pausedAt == null;
  Duration elapsed(DateTime now) {
    final d = (pausedAt ?? now).difference(startedAt);
    return d.isNegative ? Duration.zero : d;
  }

  TimerState copyWith({DateTime? startedAt, DateTime? pausedAt, bool clearPause = false, bool? needsPage, bool? pending, int? startPage}) => TimerState(
        bookId: bookId,
        title: title,
        startedAt: startedAt ?? this.startedAt,
        startPage: startPage ?? this.startPage,
        pages: pages,
        cover: cover,
        pausedAt: clearPause ? null : pausedAt ?? this.pausedAt,
        needsPage: needsPage ?? this.needsPage,
        pending: pending ?? this.pending,
      );

  static TimerState fromJson(Map<String, dynamic> j) => TimerState(
        bookId: (j['bookId'] as num).toInt(),
        title: j['title'] as String,
        startedAt: DateTime.parse(j['startedAt'] as String),
        startPage: (j['startPage'] as num?)?.toInt() ?? 0,
        pages: (j['pages'] as num?)?.toInt(),
        cover: j['cover'] as String?,
        pausedAt: j['pausedAt'] == null ? null : DateTime.parse(j['pausedAt'] as String),
        needsPage: j['needsPage'] == true,
        pending: j['pending'] == true,
      );

  Map<String, dynamic> toJson() => {
        'bookId': bookId,
        'title': title,
        'startedAt': startedAt.toUtc().toIso8601String(),
        'startPage': startPage,
        'pages': pages,
        'cover': cover,
        'pausedAt': pausedAt?.toUtc().toIso8601String(),
        'needsPage': needsPage,
        if (pending) 'pending': true,
      };
}

class HabitsToday {
  const HabitsToday({required this.date, required this.habits, required this.plants, required this.glassMl, this.timer});
  final String date;
  final List<HabitCard> habits;
  final List<PlantRow> plants;
  final int glassMl;
  final TimerState? timer;

  HabitCard? byKey(String key) => habits.where((h) => h.key == key).firstOrNull;

  HabitsToday copyWith({String? date, List<HabitCard>? habits, List<PlantRow>? plants, int? glassMl, TimerState? timer, bool clearTimer = false}) => HabitsToday(
        date: date ?? this.date,
        habits: habits ?? this.habits,
        plants: plants ?? this.plants,
        glassMl: glassMl ?? this.glassMl,
        timer: clearTimer ? null : timer ?? this.timer,
      );

  static HabitsToday fromJson(Map<String, dynamic> j) => HabitsToday(
        date: j['date'] as String,
        habits: [for (final h in j['habits'] as List) HabitCard.fromJson(h as Map<String, dynamic>)],
        plants: [for (final p in j['plants'] as List) PlantRow.fromJson(p as Map<String, dynamic>)],
        glassMl: (j['glassMl'] as num).toInt(),
        timer: j['timer'] == null ? null : TimerState.fromJson(j['timer'] as Map<String, dynamic>),
      );

  Map<String, dynamic> toJson() => {
        'date': date,
        'habits': [for (final h in habits) h.toJson()],
        'plants': [for (final p in plants) p.toJson()],
        'glassMl': glassMl,
        'timer': timer?.toJson(),
      };
}

class HabitDay {
  const HabitDay(this.date, this.value, this.goal, this.status);
  final String date;
  final num value, goal;
  final DayStatus status;
  static HabitDay fromJson(Map<String, dynamic> j) => HabitDay(j['date'] as String, j['value'] as num, j['goal'] as num, DayStatus.parse(j['status']));
}

/// `GET /api/habits/:id/history`: each day judged on its own goal, oldest first.
class HabitHistory {
  const HabitHistory(this.habit, this.days, [this.details = const {}]);
  final HabitCard habit;
  final List<HabitDay> days;

  /// What happened on each day, as lines ("09:12 · 250 ml", "Basil"); days with nothing are missing.
  final Map<String, List<String>> details;

  static HabitHistory fromJson(Map<String, dynamic> j) => HabitHistory(
        HabitCard.fromJson(j['habit'] as Map<String, dynamic>),
        [for (final d in j['days'] as List) HabitDay.fromJson(d as Map<String, dynamic>)],
        {for (final e in ((j['details'] as Map?) ?? const {}).entries) e.key as String: [for (final l in e.value as List) l as String]},
      );
}

/// A paper book being read, for the timer's "Reading now" list (`GET /api/books`).
class ReadingBook {
  const ReadingBook({required this.id, required this.title, required this.authors, required this.page, this.pages, this.cover});
  final int id;
  final String title;
  final List<String> authors;
  final int? pages;

  /// `/api/images/…` path of the cover, or null.
  final String? cover;

  /// Where the book was left.
  final int page;

  static ReadingBook fromJson(Map<String, dynamic> j) => ReadingBook(
        id: (j['id'] as num).toInt(),
        title: j['title'] as String,
        authors: [for (final a in (j['authors'] as List?) ?? const []) a as String],
        page: (j['progressPage'] as num?)?.toInt() ?? 0,
        pages: (j['pages'] as num?)?.toInt(),
        cover: j['cover'] as String?,
      );
  Map<String, dynamic> toJson() => {'id': id, 'title': title, 'authors': authors, 'progressPage': page, 'pages': pages, 'cover': cover};
}

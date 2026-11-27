import 'dart:async';
import 'dart:convert';

import '../core/api.dart';
import '../core/db.dart';
import '../core/kv.dart';
import '../core/outbox.dart';
import '../reader/highlights.dart';
import '../reader/kavita_api.dart';
import '../reader/progress_queue.dart';
import 'covers.dart';
import 'models.dart';
import 'overlay.dart';

/// Habits on the phone: the dashboard's last `/api/habits/today` answer (cached for an instant, offline start) with
/// the phone's own taps on top. Every tap goes through the outbox with a client id made when tapped, so it reaches
/// the dashboard exactly once, then the repo tries to send it and refresh without making the screen wait.
class HabitsRepo {
  HabitsRepo({required this.db, required this.kv, required this.api, required this.now, Covers? covers})
      : outbox = Outbox(db, clock: now),
        covers = covers ?? Covers(api: api);

  /// Book covers, kept as files for offline and the widget.
  final Covers covers;

  final AppDb db;
  final KeyValueStore kv;

  /// The dashboard, or null when the phone isn't connected.
  final Future<Api?> Function() api;
  final DateTime Function() now;
  final Outbox outbox;

  static const cacheKey = 'habits.today';
  static const fallbackGlassMl = 250;

  static const noticeKey = 'habits.notice';
  static const booksKey = 'books.reading';

  final _changes = StreamController<HabitsToday?>.broadcast();
  final _notices = StreamController<String>.broadcast();

  /// Things the dashboard refused that the person should hear about ("A timer was already running for Piranesi").
  Stream<String> get notices => _notices.stream;

  /// The last refresh found no dashboard (the cached view is shown).
  bool offline = false;

  /// When the cached answer came from the dashboard.
  DateTime? fetchedAt;

  /// The send-and-refresh started by the last tap, for tests and for anyone who wants to wait for it.
  Future<void>? syncing;

  Future<HabitsToday?> cached() async {
    final raw = await kv.get(cacheKey);
    if (raw == null) return null;
    final j = jsonDecode(raw) as Map<String, dynamic>;
    fetchedAt = DateTime.tryParse(j['fetchedAt'] as String? ?? '');
    return HabitsToday.fromJson(j['today'] as Map<String, dynamic>);
  }

  /// What the screens show: the cache moved to today, with the taps still waiting on top. Null before the first answer.
  Future<HabitsToday?> current() async {
    final c = await cached();
    if (c == null) return null;
    final v = applyPending(c, await outbox.pendingItems(), now());
    // A start sent without a page (the widgets' Start) begins where the book was left: the dashboard fills that in.
    // Until it answers, show the page this phone knows for the book rather than 0.
    final t = v.timer;
    if (t != null && t.pending && t.startPage == 0) {
      final known = await lastBook();
      if (known != null && known.id == t.bookId && known.page > 0) return v.copyWith(timer: t.copyWith(startPage: known.page));
    }
    return v;
  }

  /// The current view, then again after every tap and refresh.
  Stream<HabitsToday?> view() async* {
    yield await current();
    yield* _changes.stream;
  }

  Future<void> _emit() async {
    if (!_changes.isClosed) _changes.add(await current());
  }

  /// Fetches today's habits from the dashboard and caches them. Offline or refused: the cache stays.
  Future<HabitsToday?> refresh() async {
    final a = await api();
    if (a == null) return null;
    return refreshWith(a);
  }

  /// When the cached answer was asked for. Refreshes overlap (the Mac's timer, a sync, the screen opening), and an
  /// answer that took longer (the first address timing out) may land after a newer one: it is older news and goes.
  DateTime? _answerAsked;

  /// The address the last answer came from (for the sync chip: "via home Wi-Fi").
  Uri? via;

  Future<HabitsToday?> refreshWith(Api a) async {
    final asked = now();
    try {
      final j = await a.get('/api/habits/today?date=${ymd(asked)}');
      final today = HabitsToday.fromJson(j);
      final newer = _answerAsked;
      if (newer != null && asked.isBefore(newer)) {
        offline = false;
        await _emit();
        return null;
      }
      _answerAsked = asked;
      via = a.activeBase;
      fetchedAt = now();
      await kv.set(cacheKey, jsonEncode({'fetchedAt': fetchedAt!.toIso8601String(), 'today': today.toJson()}));
      // The answer has every tap sent before it was asked for.
      await outbox.purgeSent(asked);
      offline = false;
      await _emit();
      return today;
    } on ApiUnreachable {
      offline = true;
      await _emit();
    } on ApiException {
      offline = false;
      await _emit();
    } on TypeError {
      // An answer that isn't today's habits (an older dashboard): keep the cache.
      offline = false;
      await _emit();
    }
    return null;
  }

  /// A habit's last 12 weeks; null offline (history needs a connection).
  Future<HabitHistory?> history(int habitId) async {
    final a = await api();
    if (a == null || habitId < 0) return null;
    try {
      return HabitHistory.fromJson(await a.get('/api/habits/$habitId/history?date=${ymd(now())}'));
    } on ApiUnreachable {
      return null;
    } on ApiException {
      return null;
    }
  }

  /// Sends what waits.
  Future<DrainResult> drainWith(Api a) async {
    final drained = await outbox.drain(a, onRefused: onRefused);
    // The reader's Kavita places that waited go with every drain (build 5).
    if (!drained.offline) {
      try {
        final kavita = KavitaApi(() async => a);
        await ProgressQueue(db).flush(kavita);
        await HighlightsRepo(kavita: kavita, kv: kv, outbox: outbox).flush();
      } on Object {
        // Kept for the next drain.
      }
    }
    return drained;
  }

  /// Decides about a tap the dashboard refused; true when it was handled (dropped) rather than failed. A timer
  /// action is never kept as failed: a start that clashes with a running timer says so (spec §7.2a) and the running
  /// one wins; a pause, resume or stop the dashboard no longer has a timer for is simply dropped.
  Future<bool> onRefused(PendingItem item, ApiException e) async {
    if (!item.path.startsWith('/api/reading/timer')) return false;
    if (item.path == '/api/reading/timer' && e.status == 409) {
      await kv.set(noticeKey, e.message);
      _notices.add(e.message);
    }
    return true;
  }

  /// The last notice not yet shown (it may come from the widgets' background run), cleared once taken.
  Future<String?> takeNotice() async {
    final n = await kv.get(noticeKey);
    if (n == null || n.isEmpty) return null;
    await kv.set(noticeKey, '');
    return n;
  }

  /// Send what waits, then refresh. One at a time: a second call waits for the first and runs again.
  Future<void> sync() async {
    final previous = syncing;
    final run = () async {
      if (previous != null) await previous.catchError((_) {});
      final a = await api();
      if (a == null) return;
      final drained = await drainWith(a);
      if (drained.offline) {
        offline = true;
        await _emit();
        return;
      }
      await refreshWith(a);
    }();
    syncing = run;
    await run;
  }

  Map<String, dynamic> _stamp(Map<String, dynamic> body, [DateTime? at]) {
    final t = at ?? now();
    return {...body, 'at': t.toUtc().toIso8601String(), 'utcOffsetMin': t.timeZoneOffset.inMinutes};
  }

  /// Queues one tap, shows it at once, and tries to send it in the background. A tap made elsewhere (the iPhone
  /// widget) brings its own [clientId] and the time it was made ([at]).
  Future<String> tap(String path, Map<String, dynamic> body, {String method = 'POST', bool stamp = true, String? clientId, DateTime? at}) async {
    final id = await outbox.enqueue(path, stamp ? _stamp(body, at) : body, method: method, id: clientId);
    await _emit();
    unawaited(sync().catchError((_) {}));
    return id;
  }

  // ---- water ----

  Future<void> addGlass({String? clientId, DateTime? at}) async {
    final glass = (await current())?.glassMl ?? fallbackGlassMl;
    await tap('/api/habits/logs', {'habitKey': 'water', 'amount': glass}, clientId: clientId, at: at);
  }

  /// Takes the newest glass of today back: a glass still waiting is just dropped (never sent); one the dashboard
  /// has is undone there. False when there's nothing to undo.
  Future<bool> undoGlass() async => _undoNewest((await current())?.byKey('water'));

  // ---- own habits ----

  Future<void> tick(int habitId) => tap('/api/habits/logs', {'habitId': habitId});
  Future<bool> untick(int habitId) async => _undoNewest((await current())?.habits.where((h) => h.id == habitId).firstOrNull);

  Future<bool> _undoNewest(HabitCard? card) async {
    if (card == null || card.todayLogIds.isEmpty) return false;
    final target = card.todayLogIds.last;
    if (await outbox.cancel(target)) {
      await _emit();
      return true;
    }
    await tap('/api/habits/logs/undo', {'target': target}, stamp: false);
    return true;
  }

  // ---- plants ----

  /// No ids: every plant that's due (all of them when none is).
  Future<void> waterPlants([List<int> ids = const [], String? clientId, DateTime? at]) =>
      tap('/api/habits/logs', {'habitKey': 'plants', if (ids.isNotEmpty) 'plantIds': ids}, clientId: clientId, at: at);
  Future<void> addPlant(String name, int everyDays) => tap('/api/plants', {'name': name, 'everyDays': everyDays}, stamp: false);
  Future<void> editPlant(int id, {String? name, int? everyDays}) =>
      tap('/api/plants/$id', {'name': ?name, 'everyDays': ?everyDays}, method: 'PATCH', stamp: false);
  Future<void> deletePlant(int id) => tap('/api/plants/$id', {}, method: 'DELETE', stamp: false);

  // ---- goals and habits ----

  Future<void> setGoal(int habitId, num target, {int? glassMl}) =>
      tap('/api/habits/$habitId/goal', {'target': target, 'glassMl': ?glassMl, 'fromDate': ymd(now())}, method: 'PUT', stamp: false);
  Future<void> createHabit({required String name, required String icon, required Map<String, dynamic> schedule}) =>
      tap('/api/habits', {'name': name, 'icon': icon, 'schedule': schedule}, stamp: false);
  Future<void> updateHabit(int id, {String? name, String? icon, Map<String, dynamic>? schedule}) =>
      tap('/api/habits/$id', {'name': ?name, 'icon': ?icon, 'schedule': ?schedule}, method: 'PATCH', stamp: false);
  Future<void> deleteHabit(int id) => tap('/api/habits/$id', {}, method: 'DELETE', stamp: false);

  // ---- the paper-book timer ----

  Future<void> startTimer(int bookId, String title, {int? startPage, int? pages, String? cover, String? clientId, DateTime? at}) async {
    final known = await lastBook();
    await rememberLastBook(bookId, title, startPage ?? (known?.id == bookId ? known!.page : 0), cover: cover);
    await tap('/api/reading/timer', {'bookId': bookId, 'title': title, 'startPage': ?startPage, 'pages': ?pages, 'cover': ?cover}, clientId: clientId, at: at);
  }

  static const lastBookKey = 'timer.lastBook';

  /// The book the widget's Start restarts.
  Future<void> rememberLastBook(int id, String title, int page, {String? cover}) async {
    // A restart from the widget (no cover given) keeps the cover already known.
    final keep = cover ?? ((await lastBook())?.id == id ? (await lastBook())?.cover : null);
    await kv.set(lastBookKey, jsonEncode({'id': id, 'title': title, 'page': page, 'cover': keep}));
  }

  /// The book picked in the Reading tab: the widgets show it (and their Start starts it) before any timer has run.
  Future<void> pickBook(int id, String title, int page, {String? cover}) async {
    await rememberLastBook(id, title, page, cover: cover);
    await _emit();
  }

  Future<({int id, String title, int page, String? cover})?> lastBook() async {
    final raw = await kv.get(lastBookKey);
    if (raw == null) return null;
    final j = jsonDecode(raw) as Map<String, dynamic>;
    return (id: (j['id'] as num).toInt(), title: j['title'] as String, page: (j['page'] as num).toInt(), cover: j['cover'] as String?);
  }
  /// Pause, resume and stop name the book of the timer they were made for: the dashboard refuses them for another
  /// book's timer (the phone's own start may have been refused because one was already running).
  Future<int?> _timerBook() async => (await current())?.timer?.bookId;

  Future<void> pauseTimer({String? clientId, DateTime? at}) async => tap('/api/reading/timer/pause', {'bookId': ?await _timerBook()}, clientId: clientId, at: at);

  /// After more than 10 minutes paused the session ends at the pause: `endPage` then says where, and a new one starts.
  Future<void> resumeTimer({int? endPage, String? clientId, DateTime? at}) async =>
      tap('/api/reading/timer/resume', {'endPage': ?endPage, 'bookId': ?await _timerBook()}, clientId: clientId, at: at);

  /// No page: the clock stops and the timer waits for the page (asked at once, or later).
  Future<void> stopTimer({int? endPage}) async => tap('/api/reading/timer/stop', {'endPage': ?endPage, 'bookId': ?await _timerBook()});

  static const lastLinkKey = 'widget.lastLink';

  /// A widget link the app already acted on (Android may hand the same one over again after a restart).
  Future<bool> linkHandled(Uri link) async => await kv.get(lastLinkKey) == link.toString();
  Future<void> markLinkHandled(Uri link) => kv.set(lastLinkKey, link.toString());

  /// The paper books being read, newest first; the last answer when offline.
  Future<List<ReadingBook>> readingBooks() async {
    final a = await api();
    if (a != null) {
      try {
        final j = await a.get('/api/books?format=physical&status=reading');
        final books = [for (final b in (j['books'] as List?) ?? const []) ReadingBook.fromJson(b as Map<String, dynamic>)];
        await kv.set(booksKey, jsonEncode([for (final b in books) b.toJson()]));
        return books;
      } on ApiUnreachable {
        // the cached list below
      } on ApiException {
        // the cached list below
      }
    }
    final raw = await kv.get(booksKey);
    if (raw == null) return const [];
    return [for (final b in jsonDecode(raw) as List) ReadingBook.fromJson(b as Map<String, dynamic>)];
  }

  void dispose() {
    unawaited(_changes.close());
    unawaited(_notices.close());
  }
}

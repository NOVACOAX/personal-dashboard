import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/outbox.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/habits/models.dart';

import 'fake_dashboard.dart';
import 'fixtures.dart';

void main() {
  late AppDb db;
  late FakeDashboard dash;
  late HabitsRepo repo;
  late Outbox outbox;

  setUp(() {
    db = AppDb(NativeDatabase.memory());
    dash = FakeDashboard();
    outbox = Outbox(db);
    repo = HabitsRepo(db: db, kv: DbKv(db), api: () async => dash.api(), now: () => now);
  });
  tearDown(() => db.close());

  Future<HabitsToday> view() async => (await repo.current())!;
  Future<void> settle() async => repo.syncing ?? Future.value();

  test('refresh caches today and the view comes from the cache', () async {
    await repo.refresh();
    expect(cardOf(await view(), 'Water').value, 0);
    expect(dash.todayCalls, 1);
    expect(dash.requests.single, 'GET /api/habits/today');
  });

  test('a glass goes out once with its client id and the count comes back from the dashboard', () async {
    await repo.refresh();
    await repo.addGlass();
    expect(cardOf(await view(), 'Water').value, 250);
    await settle();
    expect(dash.glasses, hasLength(1));
    expect(await outbox.pending(), 0);
    final w = cardOf(await view(), 'Water');
    expect(w.value, 250);
    expect(w.pending, isFalse);
  });

  test('undo of a queued glass removes it and never sends it', () async {
    await repo.refresh();
    dash.online = false;
    await repo.addGlass();
    await settle();
    await repo.undoGlass();
    expect(await outbox.pending(), 0);
    dash.online = true;
    await repo.sync();
    expect(dash.posts, isEmpty);
    expect(cardOf(await view(), 'Water').value, 0);
  });

  test('undo after the glass was sent queues an undo for that glass', () async {
    await repo.refresh();
    await repo.addGlass();
    await settle();
    await repo.addGlass();
    await settle();
    final sent = [...dash.glasses];
    await repo.undoGlass();
    expect(cardOf(await view(), 'Water').value, 250);
    await settle();
    expect(dash.glasses, [sent.first]);
    expect(dash.posts.last, 'POST /api/habits/logs/undo');
    // A replay of the same undo changes nothing more.
    expect(cardOf(await view(), 'Water').value, 250);
  });

  test('offline: refresh fails, the cached view still comes with the overlay', () async {
    await repo.refresh();
    dash.online = false;
    await repo.addGlass();
    await repo.addGlass();
    await settle();
    expect(repo.offline, isTrue);
    final w = cardOf(await view(), 'Water');
    expect(w.value, 500);
    expect(w.pending, isTrue);
  });

  test('no cache and no dashboard: no view yet', () async {
    dash.online = false;
    await repo.refresh();
    expect(await repo.current(), isNull);
  });

  test('ticking an own habit and taking it back', () async {
    await repo.refresh();
    await repo.tick(6);
    await settle();
    expect(cardOf(await view(), 'Stretch').status, DayStatus.met);
    await repo.untick(6);
    await settle();
    expect(dash.ticks, isEmpty);
    expect(cardOf(await view(), 'Stretch').status, DayStatus.open);
  });

  test('the view stream re-emits after a tap', () async {
    await repo.refresh();
    final seen = <num>[];
    final sub = repo.view().listen((v) => seen.add(cardOf(v!, 'Water').value));
    await Future<void>.delayed(Duration.zero);
    dash.online = false;
    await repo.addGlass();
    await settle();
    await Future<void>.delayed(Duration.zero);
    await sub.cancel();
    expect(seen.first, 0);
    expect(seen.last, 250);
  });

  test('taps carry the phone time and its UTC offset', () async {
    dash.online = false;
    await repo.addGlass();
    final item = (await outbox.pendingItems()).single;
    expect(item.body['at'], now.toUtc().toIso8601String());
    expect(item.body['utcOffsetMin'], now.timeZoneOffset.inMinutes);
    expect(item.body['habitKey'], 'water');
  });

  test('a queued start refused with 409 is dropped and says which timer was running', () async {
    await repo.refresh();
    dash.timer = {'bookId': 9, 'title': 'Web Book', 'startedAt': '2026-11-23T06:00:00.000Z', 'startPage': 1, 'pausedAt': null, 'needsPage': false};
    final notices = <String>[];
    final sub = repo.notices.listen(notices.add);
    await repo.startTimer(2, 'The Overstory', startPage: 212);
    await settle();
    await Future<void>.delayed(Duration.zero);
    await sub.cancel();
    expect(notices, ['A timer was already running for Web Book']);
    expect(await outbox.pending(), 0);
    expect(await outbox.failedItems(), isEmpty);
    expect((await view()).timer!.title, 'Web Book');
    expect(await repo.takeNotice(), 'A timer was already running for Web Book');
    expect(await repo.takeNotice(), isNull);
  });

  test('replaying a stop after a lost answer shows no error', () async {
    await repo.refresh();
    await repo.startTimer(2, 'The Overstory', startPage: 212);
    await settle();
    dash.loseNextAnswer = true;
    await repo.stopTimer(endPage: 230);
    await settle();
    expect(await outbox.pending(), 1);
    await repo.sync();
    expect(await outbox.pending(), 0);
    expect(await outbox.failedItems(), isEmpty);
    expect((await view()).timer, isNull);
  });

  test('the reading-now paper books are fetched and kept for offline', () async {
    final books = await repo.readingBooks();
    expect(books.map((b) => (b.id, b.title, b.page)), [(2, 'The Overstory', 212), (3, 'Piranesi', 64)]);
    dash.online = false;
    expect((await repo.readingBooks()).length, 2);
  });

  test('after a refused start, the queued stop is not applied to the timer that was running', () async {
    await repo.refresh();
    dash.online = false;
    await repo.startTimer(2, 'The Overstory', startPage: 212);
    await repo.stopTimer(endPage: 230);
    dash.timer = {'bookId': 9, 'title': 'Web Book', 'startedAt': '2026-11-23T06:00:00.000Z', 'startPage': 1, 'pausedAt': null, 'needsPage': false};
    dash.online = true;
    await repo.sync();
    expect(dash.timer, isNotNull);
    expect(dash.timer!['pausedAt'], isNull);
    expect(await outbox.pending(), 0);
    expect(await outbox.failedItems(), isEmpty);
    expect((await view()).timer!.title, 'Web Book');
  });

  test('a glass the dashboard took stays counted when the refresh after it fails', () async {
    await repo.refresh();
    dash.failToday = true;
    await repo.addGlass();
    await settle();
    expect(dash.glasses, hasLength(1));
    expect(await outbox.pending(), 0);
    final w = cardOf(await view(), 'Water');
    expect(w.value, 250);
    expect(w.pending, isFalse);
    dash.failToday = false;
    await repo.refresh();
    expect(cardOf(await view(), 'Water').value, 250);
    expect(await outbox.pendingItems(), isEmpty);
  });

  test("a widget Start (no page given) shows the book's known page until the dashboard answers, and keeps it", () async {
    await repo.refresh();
    await repo.pickBook(2, 'The Overstory', 257);
    dash.online = false;
    await repo.startTimer(2, 'The Overstory'); // as the widget's Start does
    expect((await view()).timer!.startPage, 257);
    expect((await repo.lastBook())!.page, 257);
  });
}

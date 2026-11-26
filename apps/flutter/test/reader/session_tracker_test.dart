import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/reader/models.dart';
import 'package:personal_dashboard/reader/session_tracker.dart';

void main() {
  late DateTime now;
  late List<(Duration, ReaderPosition)> sent;
  late List<ReadingSessionRecord> logged;
  late SessionTracker tracker;
  final t0 = DateTime.utc(2026, 11, 26, 17, 0);

  ReaderPosition at(int page, [String? xpath]) =>
      ReaderPosition(seriesId: 1, volumeId: 20, chapterId: 20, libraryId: 1, page: page, bookScrollId: xpath ?? '//body/div[1]/p[$page]', at: now);
  Duration since() => now.difference(t0);
  void advance(Duration d) {
    // The screen ticks every 30 s.
    final end = now.add(d);
    while (now.isBefore(end)) {
      final step = end.difference(now) < const Duration(seconds: 30) ? end.difference(now) : const Duration(seconds: 30);
      now = now.add(step);
      tracker.tick();
    }
  }

  setUp(() {
    now = t0;
    sent = [];
    logged = [];
    tracker = SessionTracker(
      now: () => now,
      send: (p) async => sent.add((since(), p)),
      logSession: (r) async => logged.add(r),
      book: (title: 'Welcome to Dead House', format: 'epub'),
    );
  });

  test('pages 1, 2 and 3 a minute apart send three positions and no heartbeat', () {
    tracker.position(at(1));
    advance(const Duration(minutes: 1));
    tracker.position(at(2));
    advance(const Duration(minutes: 1));
    tracker.position(at(3));
    advance(const Duration(seconds: 20));
    tracker.closed();
    expect(sent.map((s) => s.$2.page), [1, 2, 3]);
    expect(logged.single, isA<ReadingSessionRecord>().having((r) => r.startPage, 'start', 1).having((r) => r.endPage, 'end', 3));
    expect(logged.single.endAt.difference(logged.single.startAt), const Duration(minutes: 2, seconds: 20));
  });

  test('12 minutes on one page, scrolling every 30 s: a heartbeat every 2 minutes Kavita can see, one session', () {
    tracker.position(at(4));
    for (var i = 0; i < 24; i++) {
      advance(const Duration(seconds: 30));
      tracker.activity();
    }
    tracker.closed();
    expect(sent.map((s) => s.$1.inMinutes), [0, 2, 4, 6, 8, 10, 12]);
    // Kavita ignores a repeat of the same page and bookScrollId, so each heartbeat differs from the one before.
    for (var i = 1; i < sent.length; i++) {
      expect(sent[i].$2.bookScrollId, isNot(sent[i - 1].$2.bookScrollId));
      expect(sent[i].$2.page, 4);
    }
    // The last one sent on closing is the real place.
    expect(logged, hasLength(1));
    expect(logged.single.endAt.difference(logged.single.startAt), const Duration(minutes: 12));
  });

  test('closing sends the real place when the last heartbeat was the alternate one', () {
    tracker.position(at(4));
    advance(const Duration(minutes: 2));
    tracker.activity();
    advance(const Duration(seconds: 1));
    expect(sent.last.$2.bookScrollId, isNull);
    tracker.closed();
    expect(sent.last.$2.bookScrollId, '//body/div[1]/p[4]');
  });

  test('11 minutes with no activity ends the session at the last activity', () {
    tracker.position(at(5));
    advance(const Duration(minutes: 3));
    tracker.activity();
    advance(const Duration(minutes: 11));
    expect(logged.single.endAt, t0.add(const Duration(minutes: 3)));
    // No heartbeat for a book put down.
    expect(sent.where((s) => s.$1 > const Duration(minutes: 3, seconds: 1) && s.$1 < const Duration(minutes: 14)), hasLength(1));
    sent.clear();
    advance(const Duration(minutes: 10));
    expect(sent, isEmpty);
  });

  test('leaving the app ends the session; coming back 30 s later starts a new one', () {
    tracker.position(at(6));
    advance(const Duration(minutes: 5));
    tracker.paused();
    expect(logged, hasLength(1));
    advance(const Duration(seconds: 30));
    tracker.activity();
    advance(const Duration(minutes: 3));
    tracker.closed();
    expect(logged, hasLength(2));
    expect(logged[1].startAt, t0.add(const Duration(minutes: 5, seconds: 30)));
    expect(logged[0].clientId, isNot(logged[1].clientId));
  });

  test('a session is what the dashboard\'s reading ingest takes', () {
    tracker.position(at(1));
    advance(const Duration(minutes: 4));
    tracker.position(at(3));
    tracker.closed();
    final j = logged.single.toIngest(utcOffsetMin: 180);
    expect(j.keys, containsAll(['clientId', 'seriesId', 'volumeId', 'chapterId', 'title', 'format', 'startAt', 'endAt', 'startPage', 'endPage', 'pagesRead', 'utcOffsetMin']));
    expect([j['seriesId'], j['volumeId'], j['chapterId'], j['title'], j['format'], j['pagesRead'], j['utcOffsetMin']], [1, 20, 20, 'Welcome to Dead House', 'epub', 2, 180]);
    expect(j['startAt'], '2026-11-26T17:00:00.000Z');
  });

  test('opening and closing at once logs nothing', () {
    tracker.position(at(1));
    advance(const Duration(seconds: 5));
    tracker.closed();
    expect(logged, isEmpty);
  });

  test('put down for 8 minutes with the screen on, then closed: the session ends soon after the last touch', () {
    tracker.position(at(2));
    advance(const Duration(minutes: 3));
    tracker.activity();
    advance(const Duration(minutes: 8));
    tracker.closed();
    expect(logged.single.endAt, t0.add(const Duration(minutes: 5)));
  });
}

import 'package:flutter/material.dart' show DateTimeRange;
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/collectors/health/backfill_cursor.dart';

final now = DateTime.utc(2026, 11, 22, 10);
DateTime d(int m, int day) => DateTime.utc(2026, m, day);
String r(DateTimeRange x) => '${x.start.toIso8601String().substring(0, 10)}..${x.end.toIso8601String().substring(0, 16)}';

void main() {
  test('first the last 3 days, then 30 older days, newest first', () {
    final c = BackfillCursor();
    expect(c.nextChunks(now).map(r), ['2026-11-20..2026-11-22T10:00', '2026-10-21..2026-11-20T00:00']);
  });

  test('advancing moves the older chunk back', () {
    final c = BackfillCursor();
    final older = c.nextChunks(now)[1];
    c.advance(older, empty: false);
    expect(c.oldestDone, d(10, 21));
    expect(c.nextChunks(now).map(r), ['2026-11-20..2026-11-22T10:00', '2026-09-21..2026-10-21T00:00']);
  });

  test('stops after 60 empty days in a row', () {
    final c = BackfillCursor();
    c.advance(c.nextChunks(now)[1], empty: true);
    expect(c.done, isFalse);
    c.advance(c.nextChunks(now)[1], empty: true);
    expect(c.done, isTrue);
    expect(c.nextChunks(now).map(r), ['2026-11-20..2026-11-22T10:00']);
  });

  test('a chunk with data resets the empty count', () {
    final c = BackfillCursor();
    c.advance(c.nextChunks(now)[1], empty: true);
    c.advance(c.nextChunks(now)[1], empty: false);
    c.advance(c.nextChunks(now)[1], empty: true);
    expect(c.done, isFalse);
  });

  test('never goes past the history limit', () {
    final c = BackfillCursor(historyLimit: d(11, 1));
    final chunks = c.nextChunks(now);
    expect(r(chunks[1]), '2026-11-01..2026-11-20T00:00');
    c.advance(chunks[1], empty: false);
    expect(c.done, isTrue);
    expect(c.nextChunks(now), hasLength(1));
  });

  test('round-trips through JSON', () {
    final c = BackfillCursor(historyLimit: d(1, 1));
    c.advance(c.nextChunks(now)[1], empty: true);
    final back = BackfillCursor.fromJson(c.toJson());
    expect(back.oldestDone, c.oldestDone);
    expect(back.historyLimit, c.historyLimit);
    expect(back.emptyDays, 30);
    expect(back.done, isFalse);
  });

  test('the recent chunk starts at the day of the last accepted upload when that is older than 3 days', () {
    final c = BackfillCursor(recentDoneUntil: DateTime.utc(2026, 11, 15, 22));
    expect(r(c.nextChunks(now).first), '2026-11-15..2026-11-22T10:00');
  });

  test('the recent chunk never reaches back more than 30 days', () {
    final c = BackfillCursor(recentDoneUntil: DateTime.utc(2026, 1, 1));
    expect(r(c.nextChunks(now).first), '2026-10-23..2026-11-22T10:00');
  });
}

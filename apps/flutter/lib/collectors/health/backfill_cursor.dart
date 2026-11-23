import 'package:flutter/material.dart' show DateTimeRange;

/// Where the Health Connect history backfill has got to. Every run re-sends the last 3 days, then one older chunk
/// (newest first) until 60 days in a row come back empty or the history limit is reached.
class BackfillCursor {
  BackfillCursor({this.oldestDone, this.historyLimit, this.emptyDays = 0, this.done = false, this.recentDoneUntil});

  /// Start of the oldest chunk the dashboard has accepted; null before the first.
  DateTime? oldestDone;

  /// How far back Health Connect lets the app read (null: no limit, with the history permission).
  DateTime? historyLimit;
  int emptyDays;
  bool done;

  /// When the last recent chunk was accepted: after days without an upload, the next recent chunk reaches back to
  /// that day so nothing in between is skipped.
  DateTime? recentDoneUntil;

  static const recentDays = 3;

  /// A recent chunk never reaches back further than this; older days are the backfill's job.
  static const maxRecentDays = 30;
  static const stopAfterEmptyDays = 60;

  static DateTime _startOfDay(DateTime t) => t.isUtc ? DateTime.utc(t.year, t.month, t.day) : DateTime(t.year, t.month, t.day);

  /// Today and the 2 days before (or back to the day of the last accepted upload, if older), up to now.
  DateTimeRange recent(DateTime now) {
    final today = _startOfDay(now);
    var start = today.subtract(const Duration(days: recentDays - 1));
    if (recentDoneUntil != null && _startOfDay(recentDoneUntil!).isBefore(start)) start = _startOfDay(recentDoneUntil!);
    final floor = today.subtract(const Duration(days: maxRecentDays));
    if (start.isBefore(floor)) start = floor;
    return DateTimeRange(start: start, end: now);
  }

  List<DateTimeRange> nextChunks(DateTime now, {int days = 30}) {
    final r = recent(now);
    final chunks = [r];
    if (done) return chunks;
    final end = oldestDone ?? r.start;
    var start = end.subtract(Duration(days: days));
    if (historyLimit != null && start.isBefore(historyLimit!)) start = historyLimit!;
    if (start.isBefore(end)) chunks.add(DateTimeRange(start: start, end: end));
    return chunks;
  }

  /// Call once the dashboard accepted an older chunk (`empty`: nothing was in it).
  void advance(DateTimeRange chunk, {required bool empty}) {
    oldestDone = chunk.start;
    emptyDays = empty ? emptyDays + chunk.duration.inDays : 0;
    if (emptyDays >= stopAfterEmptyDays || (historyLimit != null && !chunk.start.isAfter(historyLimit!))) done = true;
  }

  Map<String, dynamic> toJson() => {
        'oldestDone': oldestDone?.toIso8601String(),
        'historyLimit': historyLimit?.toIso8601String(),
        'emptyDays': emptyDays,
        'done': done,
        'recentDoneUntil': recentDoneUntil?.toIso8601String(),
      };

  static BackfillCursor fromJson(Map<String, dynamic> j) => BackfillCursor(
        oldestDone: j['oldestDone'] == null ? null : DateTime.parse(j['oldestDone'] as String),
        historyLimit: j['historyLimit'] == null ? null : DateTime.parse(j['historyLimit'] as String),
        emptyDays: (j['emptyDays'] as int?) ?? 0,
        done: j['done'] == true,
        recentDoneUntil: j['recentDoneUntil'] == null ? null : DateTime.parse(j['recentDoneUntil'] as String),
      );
}

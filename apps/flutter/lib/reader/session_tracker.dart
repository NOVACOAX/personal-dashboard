import 'dart:async';

import 'package:uuid/uuid.dart';

import 'models.dart';

/// One stretch of reading in Hearth, as the dashboard's `/api/ingest/reading` takes it.
class ReadingSessionRecord {
  const ReadingSessionRecord({
    required this.clientId, required this.seriesId, required this.volumeId, required this.chapterId, required this.title, required this.format,
    required this.startAt, required this.endAt, required this.startPage, required this.endPage, this.wordsRead,
  });
  final String clientId;
  final int seriesId, volumeId, chapterId, startPage, endPage;
  final String title, format;
  final DateTime startAt, endAt;
  final int? wordsRead;

  int get pagesRead => endPage > startPage ? endPage - startPage : 0;

  Map<String, dynamic> toIngest({required int utcOffsetMin}) => {
        'clientId': clientId, 'seriesId': seriesId, 'volumeId': volumeId, 'chapterId': chapterId, 'title': title, 'format': format,
        'startAt': startAt.toUtc().toIso8601String(), 'endAt': endAt.toUtc().toIso8601String(), 'startPage': startPage, 'endPage': endPage,
        'pagesRead': pagesRead, 'wordsRead': ?wordsRead, 'utcOffsetMin': utcOffsetMin,
      };
}

/// Reading time, recorded twice over (build 5 spec §3.4):
/// - **in Kavita**, live: every new place goes to Kavita's progress, and while the user reads on one place a heartbeat
///   every [heartbeat] keeps Kavita's session open (it closes one after 10 quiet minutes). Kavita ignores a call that
///   repeats its stored page and bookScrollId, so a heartbeat on an unchanged place alternates the bookScrollId
///   with none; the real place is sent again on the next heartbeat and when the reader closes.
/// - **in Hearth's own log**: a session runs from the first place or touch to the last activity, and ends when the
///   reader closes, the app goes to the background, or after [idle] with no page turn or touch. Each is logged once.
///
/// A heartbeat goes only after activity since the last send, so a book put down doesn't stretch Kavita's session.
/// The screen calls [tick] every 30 s.
class SessionTracker {
  SessionTracker({
    required this.now, required this.send, required this.logSession, required this.book,
    this.heartbeat = const Duration(minutes: 2), this.idle = const Duration(minutes: 10), this.minimum = const Duration(seconds: 10),
  });

  final DateTime Function() now;
  final Future<void> Function(ReaderPosition) send;
  final Future<void> Function(ReadingSessionRecord) logSession;
  final ({String title, String format}) book;
  final Duration heartbeat, idle;

  /// Shorter than this (opened and closed at once) isn't reading.
  final Duration minimum;

  ReaderPosition? _current;
  ReaderPosition? _lastSent;
  DateTime? _lastSentAt;
  DateTime? _lastActivity;

  DateTime? _start;
  int _startPage = 0;

  bool get reading => _start != null;

  /// A new place (reader.js's first element on screen, or a page turned): sent at once if it changed.
  void position(ReaderPosition p) {
    _current = p;
    _touch();
    if (_lastSent == null || p != _lastSent) _send(p);
  }

  /// A scroll or a touch.
  void activity() {
    if (_current == null) return;
    _touch();
  }

  void tick() {
    final t = now();
    if (_start != null && _lastActivity != null && t.difference(_lastActivity!) > idle) {
      _end(_lastActivity!);
      return;
    }
    final cur = _current;
    if (_start == null || cur == null || _lastSentAt == null || _lastActivity == null) return;
    if (t.difference(_lastSentAt!) >= heartbeat && _lastActivity!.isAfter(_lastSentAt!)) {
      _send(cur == _lastSent ? _alternate(cur) : cur);
    }
  }

  /// The app went to the background: the session ends now.
  void paused() {
    _flushPlace();
    if (_start == null) return;
    // A book put down with the screen on isn't being read: the session ends at most a heartbeat after the last
    // page turn or touch.
    final t = now();
    final cap = _lastActivity?.add(heartbeat);
    _end(cap != null && cap.isBefore(t) ? cap : t);
  }

  /// The reader closed.
  void closed() => paused();

  void _touch() {
    final t = now();
    _lastActivity = t;
    if (_start == null) {
      _start = t;
      _startPage = _current?.page ?? 0;
    }
  }

  /// The real place, if the last call was the alternate.
  void _flushPlace() {
    final cur = _current;
    if (cur != null && cur != _lastSent) _send(cur);
  }

  ReaderPosition _alternate(ReaderPosition p) => ReaderPosition(
        seriesId: p.seriesId, volumeId: p.volumeId, chapterId: p.chapterId, libraryId: p.libraryId, page: p.page,
        // EPUB: the element ↔ none. PDF (no element): none ↔ a marker Kavita stores and never reads for a PDF.
        bookScrollId: _lastSent?.bookScrollId == null ? (p.bookScrollId ?? '#') : null,
        at: now(), deliberateBack: p.deliberateBack,
      );

  void _send(ReaderPosition p) {
    _lastSent = p;
    _lastSentAt = now();
    unawaited(send(p).catchError((Object _) {}));
  }

  void _end(DateTime end) {
    final start = _start!;
    final cur = _current;
    _start = null;
    if (cur == null || end.difference(start) < minimum) return;
    unawaited(logSession(ReadingSessionRecord(
      clientId: const Uuid().v4(), seriesId: cur.seriesId, volumeId: cur.volumeId, chapterId: cur.chapterId, title: book.title, format: book.format,
      startAt: start, endAt: end, startPage: _startPage, endPage: cur.page,
    )).catchError((Object _) {}));
  }
}

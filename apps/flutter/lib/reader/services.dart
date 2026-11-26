import 'dart:async';

import '../core/api.dart';
import '../core/db.dart';
import '../core/kv.dart';
import '../core/outbox.dart';
import '../habits/covers.dart';
import 'kavita_api.dart';
import 'library_repo.dart';
import 'models.dart';
import 'progress_queue.dart';
import 'session_tracker.dart';

/// The reader's parts, made from what the app already has (the dashboard connection, the local database).
class ReaderServices {
  ReaderServices({required this.api, required this.kv, required this.db, required this.now, required this.covers, this.afterLog})
      : kavita = KavitaApi(api),
        queue = ProgressQueue(db),
        outbox = Outbox(db, clock: now) {
    library = LibraryRepo(api: api, kavita: kavita, kv: kv);
  }

  final Future<Api?> Function() api;
  final KeyValueStore kv;
  final AppDb db;
  final DateTime Function() now;
  final Covers covers;
  final KavitaApi kavita;
  final ProgressQueue queue;
  final Outbox outbox;
  late final LibraryRepo library;

  /// After a session is logged: try to send it (the habits' send-and-refresh).
  final Future<void> Function()? afterLog;

  /// A place to Kavita now; if Kavita can't be reached (or is failing), it waits in [queue].
  Future<void> sendProgress(ReaderPosition p) async {
    try {
      await kavita.saveProgress(p);
    } on ApiUnreachable {
      await queue.add(p);
    } on ApiException catch (e) {
      if (e.status >= 500 || e.status == 401 || e.status == 408 || e.status == 429) await queue.add(p);
    }
  }

  /// A reading session into the local log and the outbox, for the dashboard (exactly once, by its client id).
  Future<void> logSession(ReadingSessionRecord r) async {
    await db.customStatement(
      'insert or ignore into reading_session (client_id, series_id, volume_id, chapter_id, title, format, start_at, end_at, start_page, end_page, words_read) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [r.clientId, r.seriesId, r.volumeId, r.chapterId, r.title, r.format, r.startAt.millisecondsSinceEpoch, r.endAt.millisecondsSinceEpoch, r.startPage, r.endPage, r.wordsRead],
    );
    await outbox.enqueue('/api/ingest/reading', r.toIngest(utcOffsetMin: r.startAt.toLocal().timeZoneOffset.inMinutes), id: r.clientId);
    if (afterLog != null) unawaited(afterLog!().catchError((Object _) {}));
  }

  /// Places that waited, sent now (opening a book; the outbox drains do it too).
  Future<void> flushQueue() async {
    try {
      await queue.flush(kavita);
    } on Object {
      // Kept for next time.
    }
  }

  SessionTracker tracker(LibraryBook book) => SessionTracker(now: now, send: sendProgress, logSession: logSession, book: (title: book.title, format: book.format));
}

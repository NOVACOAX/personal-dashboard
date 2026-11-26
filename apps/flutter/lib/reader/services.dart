import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

import '../core/api.dart';
import '../core/db.dart';
import '../core/kv.dart';
import '../core/outbox.dart';
import '../habits/covers.dart';
import 'kavita_api.dart';
import 'highlights.dart';
import 'library_repo.dart';
import 'models.dart';
import 'offline/book_store.dart';
import 'progress_queue.dart';
import 'session_tracker.dart';

/// The reader's parts, made from what the app already has (the dashboard connection, the local database).
class ReaderServices {
  ReaderServices({required this.api, required this.kv, required this.db, required this.now, required this.covers, this.afterLog, Future<Directory> Function()? booksDir})
      : _booksDir = booksDir ?? (() async => Directory('${(await getApplicationSupportDirectory()).path}/books')),
        kavita = KavitaApi(api),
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
  late final HighlightsRepo highlights = HighlightsRepo(kavita: kavita, kv: kv, outbox: outbox);

  final Future<Directory> Function() _booksDir;
  Future<BookStore?>? _store;

  /// Downloaded books; null where the device has no app storage (tests).
  Future<BookStore?> store() => _store ??= () async {
        try {
          return BookStore(await _booksDir());
        } on Object {
          return null;
        }
      }();

  /// Downloads running now: book id → how far (0–1).
  final downloads = ValueNotifier<Map<int, double>>(const {});

  /// Every chapter of the book is on the device.
  Future<bool> isDownloaded(LibraryBook b) async {
    final s = await store();
    if (s == null || b.chapterIds.isEmpty) return false;
    for (final c in b.chapterIds) {
      if (!await s.isDownloaded(c)) return false;
    }
    return true;
  }

  /// Downloads a book (carries on where it stopped). Throws when the network goes.
  Future<void> download(LibraryBook b) async {
    final s = await store();
    if (s == null || downloads.value.containsKey(b.bookId)) return;
    void set(double v) => downloads.value = {...downloads.value, b.bookId: v};
    set(0);
    try {
      await s.download(b, kavita, pages: b.pages, onProgress: set);
    } finally {
      downloads.value = {...downloads.value}..remove(b.bookId);
    }
  }

  Future<void> removeDownload(LibraryBook b) async {
    final s = await store();
    for (final c in b.chapterIds) {
      await s?.remove(c);
    }
    downloads.value = {...downloads.value}; // tell the screens
  }

  Future<int> bytesOf(LibraryBook b) async {
    final s = await store();
    var n = 0;
    for (final c in b.chapterIds) {
      n += await s?.bytesUsed(c) ?? 0;
    }
    return n;
  }

  /// The last place read on this device, per chapter: where an offline book opens.
  Future<void> rememberPlace(ReaderPosition p) => kv.set('reader.place.${p.chapterId}', jsonEncode(p.toJson()));
  Future<ReaderPosition?> place(int chapterId) async {
    final raw = await kv.get('reader.place.$chapterId');
    return raw == null ? null : ReaderPosition.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  /// After a session is logged: try to send it (the habits' send-and-refresh).
  final Future<void> Function()? afterLog;

  /// When each open chapter last agreed with Kavita (opened at its place, or a place sent).
  final _synced = <int, DateTime>{};

  /// Kavita is further on than an open reader (the user read on elsewhere meanwhile): the screen moves there.
  void Function(ReaderPosition kavita)? onBehind;

  /// A quiet spell after which the next place is checked against Kavita first.
  static const recheckAfter = Duration(minutes: 10);

  /// A reader opened a chapter at Kavita's place.
  void opened(int chapterId) => _synced[chapterId] = now();

  /// A place to Kavita now; if Kavita can't be reached (or is failing), it waits in [queue]. After a quiet spell, a
  /// reader left open may be behind Kavita (read further on another device): then nothing is sent, and [onBehind]
  /// moves the reader to Kavita's place, so Kavita never goes back because a phone was picked up again.
  Future<void> sendProgress(ReaderPosition p) async {
    try {
      final synced = _synced[p.chapterId];
      if (!p.deliberateBack && (synced == null || now().difference(synced) > recheckAfter)) {
        final there = await kavita.getProgress(p.chapterId);
        if (there != null && there.page > p.page && (synced == null || there.at.isAfter(synced))) {
          _synced[p.chapterId] = now();
          onBehind?.call(there);
          return;
        }
      }
      await kavita.saveProgress(p);
      _synced[p.chapterId] = now();
      await queue.sentLive(p);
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

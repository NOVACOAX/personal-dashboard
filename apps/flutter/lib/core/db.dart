import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift_flutter/drift_flutter.dart';
import 'package:path_provider/path_provider.dart';

import 'kv.dart';

/// The app's local database (SQLite through drift, plain SQL, no generated code): the outbox, small key-values
/// (collector state, the cached today glance) and the last sync report.
class AppDb extends GeneratedDatabase {
  AppDb(super.executor);

  /// The on-device database file, shared by the app and the background job.
  /// The app and the WorkManager job run in different isolates: share one connection between them.
  /// On the Mac (not sandboxed) the documents folder is the user's own ~/Documents: keep it in Application Support.
  factory AppDb.open() => AppDb(driftDatabase(
        name: 'dashboard',
        native: DriftNativeOptions(shareAcrossIsolates: true, databaseDirectory: Platform.isMacOS ? getApplicationSupportDirectory : null),
      ));

  @override
  Iterable<TableInfo<Table, dynamic>> get allTables => const [];

  @override
  int get schemaVersion => 3;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) async {
          await customStatement('''
            create table outbox (
              client_id text primary key,
              path text not null,
              body text not null,
              created_at integer not null,
              status text not null default 'pending',
              error text,
              sending_at integer
            )''');
          await customStatement('create table kv (key text primary key, value text not null)');
          await _readerTables();
        },
        onUpgrade: (m, from, to) async {
          // 2 (build 2): an item being sent is claimed, so Undo can't take it back mid-send.
          if (from < 2) await customStatement('alter table outbox add column sending_at integer');
          if (from < 3) await _readerTables();
        },
        beforeOpen: (details) async {
          await customStatement('pragma journal_mode = wal');
          // If another connection is writing, wait for it rather than failing with "database is locked".
          await customStatement('pragma busy_timeout = 5000');
        },
      );
}

extension on AppDb {
  /// 3 (build 5): the reader's own log of reading sessions, and Kavita places waiting to be sent.
  Future<void> _readerTables() async {
    await customStatement('''
      create table if not exists reading_session (
        id integer primary key autoincrement,
        client_id text not null unique,
        series_id integer not null,
        volume_id integer not null,
        chapter_id integer not null,
        title text not null,
        format text not null,
        start_at integer not null,
        end_at integer not null,
        start_page integer not null,
        end_page integer not null,
        words_read integer,
        sent integer not null default 0
      )''');
    await customStatement('create table if not exists pending_progress (chapter_id integer primary key, body text not null, at integer not null)');
  }
}

/// [KeyValueStore] in the `kv` table.
class DbKv implements KeyValueStore {
  DbKv(this.db);
  final AppDb db;

  @override
  Future<String?> get(String key) async {
    final rows = await db.customSelect('select value from kv where key = ?', variables: [Variable.withString(key)]).get();
    return rows.isEmpty ? null : rows.first.read<String>('value');
  }

  @override
  Future<void> set(String key, String value) => db.customStatement(
        'insert into kv (key, value) values (?, ?) on conflict(key) do update set value = excluded.value',
        [key, value],
      );
}

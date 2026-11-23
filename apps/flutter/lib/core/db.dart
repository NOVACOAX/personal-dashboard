import 'package:drift/drift.dart';
import 'package:drift_flutter/drift_flutter.dart';

import 'kv.dart';

/// The app's local database (SQLite through drift, plain SQL, no generated code): the outbox, small key-values
/// (collector state, the cached today glance) and the last sync report.
class AppDb extends GeneratedDatabase {
  AppDb(super.executor);

  /// The on-device database file, shared by the app and the background job.
  factory AppDb.open() => AppDb(driftDatabase(name: 'dashboard'));

  @override
  Iterable<TableInfo<Table, dynamic>> get allTables => const [];

  @override
  int get schemaVersion => 1;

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
              error text
            )''');
          await customStatement('create table kv (key text primary key, value text not null)');
        },
        beforeOpen: (details) async {
          await customStatement('pragma journal_mode = wal');
        },
      );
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

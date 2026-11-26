import '../core/api.dart';
import '../core/db.dart';
import '../core/kv.dart';
import '../habits/covers.dart';
import 'kavita_api.dart';
import 'library_repo.dart';

/// The reader's parts, made from what the app already has (the dashboard connection, the local database).
class ReaderServices {
  ReaderServices({required this.api, required this.kv, required this.db, required this.now, required this.covers})
      : kavita = KavitaApi(api) {
    library = LibraryRepo(api: api, kavita: kavita, kv: kv);
  }

  final Future<Api?> Function() api;
  final KeyValueStore kv;
  final AppDb db;
  final DateTime Function() now;
  final Covers covers;
  final KavitaApi kavita;
  late final LibraryRepo library;
}

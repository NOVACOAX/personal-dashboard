import 'package:http/http.dart' as http;

import '../collectors/health/health_channel.dart';
import '../collectors/screen_time/usage_channel.dart';
import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../core/kv.dart';
import '../core/outbox.dart';
import '../sync/sync_runner.dart';
import 'services.dart';

/// Syncing as the screens see it (the real one runs the collectors; tests fake it).
abstract class SyncService {
  Future<SyncReport?> lastReport();
  Future<bool> due();
  Future<SyncReport> syncNow(Config config);
  Future<int> pending();
  Future<List<FailedItem>> failed();
}

class DbSyncService implements SyncService {
  DbSyncService(this.db, this.client);
  final AppDb db;
  final http.Client client;
  Future<SyncReport>? _running;

  @override
  Future<SyncReport?> lastReport() => SyncRunner(const [], Outbox(db), db).lastReport();
  @override
  Future<bool> due() => SyncRunner(const [], Outbox(db), db).due();
  @override
  Future<int> pending() => Outbox(db).pending();
  @override
  Future<List<FailedItem>> failed() => Outbox(db).failedItems();

  /// One run at a time: a second tap waits for the running one.
  @override
  Future<SyncReport> syncNow(Config config) => _running ??= () async {
        try {
          return await (await buildRunner(db, background: false)).runAll(Api(config, client: client), config);
        } finally {
          _running = null;
        }
      }();
}

/// Everything the screens need, in one place so tests can swap any of it.
class AppDeps {
  AppDeps({
    required this.configs,
    required this.client,
    required this.kv,
    required this.sync,
    required this.usage,
    required this.health,
    required this.onFirstSetup,
    required this.now,
    this.onDisconnect,
  });

  final ConfigStore configs;
  final http.Client client;
  final KeyValueStore kv;
  final SyncService sync;
  final UsageSource usage;
  final HealthSource health;

  /// After the phone is first connected (schedules the hourly background sync).
  final Future<void> Function() onFirstSetup;
  final Future<void> Function()? onDisconnect;
  final DateTime Function() now;

  Api api(Config c) => Api(c, client: client);
}

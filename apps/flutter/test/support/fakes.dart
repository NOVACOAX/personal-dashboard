import 'dart:io';
import 'dart:typed_data';

import 'package:drift/native.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/collectors/health/health_channel.dart';
import 'package:personal_dashboard/collectors/screen_time/usage_channel.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/core/outbox.dart';
import 'package:personal_dashboard/habits/covers.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/mac/mac_channel.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

class MemoryConfigStore implements ConfigStore {
  Config? saved;
  @override
  Future<Config?> load() async => saved;
  @override
  Future<void> save(Config c) async => saved = c;
  @override
  Future<void> clear() async => saved = null;
  @override
  Future<String> installId() async => 'install-1';
}

class FakeUsage implements UsageSource {
  bool access = false;
  var opened = 0;
  @override
  Future<bool> hasAccess() async => access;
  @override
  Future<void> openAccessSettings() async => opened++;
  @override
  Future<List<UsageEvent>> queryEvents(DateTime start, DateTime end) async => [];
  @override
  Future<String?> homePackage() async => null;
  @override
  Future<Map<String, String>> labels(List<String> pkgs) async => {};
  @override
  Future<Uint8List?> iconPng(String pkg) async => null;
}

class FakeHealth implements HealthSource {
  String state = 'installed';
  Set<String> grantedSet = {};
  var requested = 0;
  @override
  Future<String> status() async => state;
  @override
  Future<Set<String>> requestPermissions() async {
    requested++;
    return grantedSet = HealthPerm.all.toSet();
  }

  @override
  Future<Set<String>> granted() async => grantedSet;
  @override
  Future<void> openSettings() async {}
  int? expiresAt;
  @override
  Future<int?> appExpiresAt() async => expiresAt;
  @override
  Future<List<HealthBucket>> buckets(String metric, DateTime start, DateTime end, int bucketSec) async => [];
  @override
  Future<List<HealthSample>> samples(String metric, DateTime start, DateTime end) async => [];
  @override
  Future<List<HealthWorkout>> workouts(DateTime start, DateTime end) async => [];
}

class FakeSync implements SyncService {
  SyncReport? report;
  var runs = 0;
  @override
  Future<SyncReport?> lastReport() async => report;
  @override
  Future<bool> due() async => false;
  @override
  Future<SyncReport>? get running => null;
  @override
  Future<SyncReport> syncNow(Config c) async {
    runs++;
    return report = SyncReport(at: DateTime.utc(2026, 11, 23, 7, 42), items: const [], via: c.urls.first.toString());
  }

  @override
  Future<int> pending() async => 0;
  @override
  Future<List<FailedItem>> failed() async => const [];
}

const testConfig = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');

/// Deps whose HTTP calls go to [handler]. Habits keep their cache and outbox in an in-memory database ([db]).
AppDeps fakeDeps(Future<http.Response> Function(http.Request r) handler, {MemoryConfigStore? configs, KeyValueStore? kv, FakeSync? sync, DateTime? now, DateTime Function()? clock, AppDb? db, Uri? launchedFrom, Stream<bool>? networkUp, Directory? coverDir, AppPlatform platform = AppPlatform.android, Directory? appGroup, FakeHealth? health, MacChannel? mac, Directory? booksDir}) {
  final cfgs = configs ?? MemoryConfigStore();
  final client = MockClient(handler);
  DateTime time() => clock?.call() ?? now ?? DateTime(2026, 11, 23, 10, 44);
  final database = db ?? AppDb(NativeDatabase.memory());
  return AppDeps(
    configs: cfgs,
    client: client,
    kv: kv ?? MemoryKv(),
    sync: sync ?? FakeSync(),
    usage: FakeUsage(),
    health: health ?? FakeHealth(),
    onFirstSetup: () async {},
    platform: platform,
    mac: mac,
    appGroup: appGroup == null ? null : () async => appGroup,
    initialWidgetUri: () async => launchedFrom,
    networkUp: networkUp,
    now: time,
    booksDir: () async => booksDir ?? Directory.systemTemp.createTempSync('books'),
    habits: HabitsRepo(
      db: database,
      kv: DbKv(database),
      api: () async => Api(cfgs.saved ?? testConfig.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client),
      now: time,
      covers: coverDir == null ? null : Covers(dir: () async => coverDir, api: () async => Api(cfgs.saved ?? testConfig.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client)),
    ),
  );
}

import 'dart:io';

import 'package:package_info_plus/package_info_plus.dart';

import '../collectors/collector.dart';
import '../collectors/health/health_channel.dart';
import '../collectors/health/health_collector.dart';
import '../collectors/screen_time/screen_time_collector.dart';
import '../collectors/screen_time/usage_channel.dart';
import '../core/db.dart';
import '../core/outbox.dart';
import '../habits/habits_repo.dart';
import '../sync/sync_runner.dart';

/// The collectors this platform has. Android only in build 1; the iPhone's arrive in build 3.
Future<List<Collector>> platformCollectors(AppDb db, {required bool background}) async {
  if (!Platform.isAndroid) return const [];
  final version = (await PackageInfo.fromPlatform()).version;
  final kv = DbKv(db);
  return [
    ScreenTimeCollector(const UsageChannel(), kv, appVersion: version, osBuild: Platform.operatingSystemVersion),
    HealthCollector(const HealthChannel(), kv, appVersion: version, background: background),
  ];
}

Future<SyncRunner> buildRunner(AppDb db, {required bool background, HabitsRepo? habits}) async => SyncRunner(
      await platformCollectors(db, background: background),
      Outbox(db),
      db,
      habits: habits ?? HabitsRepo(db: db, kv: DbKv(db), api: () async => null, now: DateTime.now),
    );

import '../collectors/collector.dart';
import '../collectors/health/health_channel.dart';
import '../collectors/health/health_collector.dart';
import '../collectors/screen_time/screen_time_collector.dart';
import '../collectors/screen_time/usage_channel.dart';
import '../core/api.dart';
import '../core/config.dart';
import '../core/kv.dart';

/// The quick run's screen-time window: enough to cover a stretched WorkManager interval several times over.
const quickWindow = Duration(hours: 6);

/// Android's 15-minute quick run (stage 3 build 3): screen time from the last 6 hours and health, so the walk
/// reminder sees the phone in use and the steps that end a sitting spell sooner than the hourly sync would show them.
List<Collector> quickCollectors(KeyValueStore kv, {required UsageSource usage, required HealthSource health, required String appVersion, String? osBuild}) => [
      ScreenTimeCollector(usage, kv, appVersion: appVersion, osBuild: osBuild, window: quickWindow),
      HealthCollector(health, kv, appVersion: appVersion, background: true),
    ];

/// Runs [collectors] one after another; one that throws never stops the next. No outbox drain, no habits refresh,
/// no presence ping (a background run must never count as use) and no sync report: the Sync screen keeps showing the
/// full hourly sync.
Future<void> runQuickSync(Api api, Config config, {required List<Collector> collectors}) async {
  for (final c in collectors) {
    try {
      await c.run(api, config);
    } catch (_) {
      // The hourly sync reports this collector's problems.
    }
  }
}

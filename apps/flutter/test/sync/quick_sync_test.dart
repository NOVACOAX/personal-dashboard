import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/collectors/collector.dart';
import 'package:personal_dashboard/collectors/health/health_collector.dart';
import 'package:personal_dashboard/collectors/screen_time/screen_time_collector.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/core/outbox.dart';
import 'package:personal_dashboard/sync/quick_sync.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

import '../support/fakes.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'i');

class Recording implements Collector {
  Recording(this.key, {this.throws = false});
  @override
  final String key;
  @override
  String get label => key;
  final bool throws;
  var runs = 0;
  @override
  Future<CollectResult> run(Api api, Config config, {DateTime? now}) async {
    runs++;
    if (throws) throw StateError('boom');
    await api.post('/api/ingest/$key', {'x': 1});
    return const CollectResult(ok: true, summary: 'Sent');
  }
}

void main() {
  late AppDb db;
  setUp(() => db = AppDb(NativeDatabase.memory()));
  tearDown(() => db.close());

  test('the quick collectors are screen time over 6 hours and health, in the background', () {
    final cs = quickCollectors(MemoryKv(), usage: FakeUsage(), health: FakeHealth(), appVersion: '1', osBuild: '16');
    expect(cs.map((c) => c.runtimeType), [ScreenTimeCollector, HealthCollector]);
    expect((cs.first as ScreenTimeCollector).window, const Duration(hours: 6));
    expect((cs.last as HealthCollector).background, isTrue);
  });

  test('the quick run sends screen time and health, posts nothing to /api/ingest/presence, and leaves sync.lastReport alone (RF5)', () async {
    final paths = <String>[];
    final api = Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient((r) async {
      paths.add(r.url.path);
      return http.Response('{}', 200);
    }));
    final at = DateTime.utc(2026, 12, 2, 10);
    final before = await SyncRunner([Recording('screentime')], Outbox(db), db, clock: () => at).runAll(api, config);
    paths.clear();

    final screen = Recording('screentime', throws: true), health = Recording('health');
    await runQuickSync(api, config, collectors: [screen, health]);
    expect(screen.runs, 1);
    expect(health.runs, 1);
    expect(paths, ['/api/ingest/health']);
    expect(paths.where((p) => p.contains('presence')), isEmpty);
    final after = await SyncRunner(const [], Outbox(db), db).lastReport();
    expect(after!.at, before.at);
    expect(after.items.map((i) => i.key), ['screentime']);
  });
}

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/collectors/collector.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/core/outbox.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'i');

class FakeCollector implements Collector {
  FakeCollector(this.key, this.label, this.body);
  @override
  final String key;
  @override
  final String label;
  final Future<CollectResult> Function() body;
  var runs = 0;
  @override
  Future<CollectResult> run(Api api, Config config, {DateTime? now}) {
    runs++;
    return body();
  }
}

void main() {
  late AppDb db;
  setUp(() => db = AppDb(NativeDatabase.memory()));
  tearDown(() => db.close());
  final api = Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient((r) async => http.Response('{}', 200)));
  final at = DateTime.utc(2026, 11, 22, 10);

  test('one collector throwing does not stop the next, and its report says what went wrong', () async {
    final broken = FakeCollector('screentime', 'Screen time', () async => throw StateError('usage stats exploded'));
    final fine = FakeCollector('health', 'Health Connect', () async => const CollectResult(ok: true, summary: 'Sent 3 step minutes'));
    final report = await SyncRunner([broken, fine], Outbox(db), db, clock: () => at).runAll(api, config);
    expect(fine.runs, 1);
    expect(report.items.map((i) => (i.key, i.ok)), [('screentime', false), ('health', true)]);
    expect(report.items.first.problem, contains('usage stats exploded'));
    expect(report.items.last.summary, 'Sent 3 step minutes');
  });

  test('a skipped collector (permission off) is reported with its problem, others still run', () async {
    final off = FakeCollector('screentime', 'Screen time', () async => const CollectResult(ok: false, problem: 'Usage access is off', action: 'usage_access'));
    final fine = FakeCollector('health', 'Health Connect', () async => const CollectResult(ok: true));
    final report = await SyncRunner([off, fine], Outbox(db), db, clock: () => at).runAll(api, config);
    expect(report.items.first.problem, 'Usage access is off');
    expect(report.items.first.action, 'usage_access');
    expect(fine.runs, 1);
  });

  test('after the run, today\'s habits are fetched and cached', () async {
    final seen = <String>[];
    final api2 = Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient((r) async {
      seen.add('${r.method} ${r.url.path}');
      if (r.url.path == '/api/habits/today') {
        return http.Response('{"date":"2026-11-22","habits":[],"plants":[],"glassMl":250,"timer":null}', 200);
      }
      return http.Response('{}', 200);
    }));
    final kv = MemoryKv();
    final habits = HabitsRepo(db: db, kv: kv, api: () async => api2, now: () => at);
    final outbox = Outbox(db);
    await outbox.enqueue('/api/habits/logs', {'habitKey': 'water'});
    await SyncRunner([], outbox, db, clock: () => at, habits: habits).runAll(api2, config);
    expect(seen, ['POST /api/habits/logs', 'GET /api/habits/today']);
    expect((await habits.cached())?.glassMl, 250);
  });

  test('drains the outbox first', () async {
    final outbox = Outbox(db);
    await outbox.enqueue('/p', {'a': 1});
    final report = await SyncRunner([], outbox, db, clock: () => at).runAll(api, config);
    expect(report.outboxSent, 1);
    expect(await outbox.pending(), 0);
  });

  test('stores the last report and keeps each collector\'s last success', () async {
    var ok = true;
    final c = FakeCollector('health', 'Health Connect', () async => ok ? const CollectResult(ok: true, summary: 'Sent 1 workout') : const CollectResult(ok: false, problem: 'down'));
    final runner = SyncRunner([c], Outbox(db), db, clock: () => at);
    await runner.runAll(api, config);
    ok = false;
    await SyncRunner([c], Outbox(db), db, clock: () => at.add(const Duration(hours: 1))).runAll(api, config);
    final last = (await runner.lastReport())!;
    expect(last.at, at.add(const Duration(hours: 1)));
    expect(last.items.single.ok, isFalse);
    expect(last.items.single.lastOkAt, at);
    expect(last.items.single.lastOkSummary, 'Sent 1 workout');
  });

  test('says which address it used', () async {
    final report = await SyncRunner([FakeCollector('h', 'H', () async {
      return const CollectResult(ok: true);
    })], Outbox(db), db, clock: () => at).runAll(api, config);
    expect(report.via, 'https://a.ts.net');
  });

  test('due: never run, or more than 15 minutes ago', () async {
    final runner = SyncRunner([], Outbox(db), db, clock: () => at);
    expect(await runner.due(), isTrue);
    await runner.runAll(api, config);
    expect(await SyncRunner([], Outbox(db), db, clock: () => at.add(const Duration(minutes: 10))).due(), isFalse);
    expect(await SyncRunner([], Outbox(db), db, clock: () => at.add(const Duration(minutes: 16))).due(), isTrue);
  });

  test('not offline when nothing needed the dashboard (every collector skipped)', () async {
    final off = FakeCollector('screentime', 'Screen time', () async => const CollectResult(ok: false, problem: 'Usage access is off'));
    final quiet = Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient((r) async => throw StateError('no request expected')));
    final report = await SyncRunner([off], Outbox(db), db, clock: () => at).runAll(quiet, config);
    expect(report.offline, isFalse);
  });

  test('offline when the dashboard could not be reached', () async {
    final c = FakeCollector('screentime', 'Screen time', () async => const CollectResult(ok: false, problem: 'x'));
    final down = Api(config.withUrls([Uri.parse('https://a.ts.net')]), client: MockClient((r) async => throw http.ClientException('down')));
    await Outbox(db).enqueue('/p', {'a': 1});
    final report = await SyncRunner([c], Outbox(db), db, clock: () => at).runAll(down, config);
    expect(report.offline, isTrue);
  });
}

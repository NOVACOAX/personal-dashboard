import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/mac/mac_channel.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/mac/mac_runtime.dart';

import '../habits/fake_dashboard.dart';
import '../support/fakes.dart';
import 'fake_mac_channel.dart';

class CountingJob implements MacJob {
  CountingJob({this.throws = false});
  final bool throws;
  var runs = 0;
  @override
  Future<void> step() async {
    runs++;
    if (throws) throw StateError('boom');
  }
}

void main() {
  late FakeMacChannel channel;
  late DateTime now;
  late int syncs;
  late int drains;
  Completer<void>? hold;

  MacRuntime runtime({List<MacJob> jobs = const [], Stream<bool>? networkUp}) => MacRuntime(
        channel: channel,
        sync: () async {
          syncs++;
          if (hold != null) await hold!.future;
        },
        drainWidgets: () async => drains++,
        now: () => now,
        jobs: jobs,
        networkUp: networkUp,
        ticker: false,
      );

  setUp(() {
    channel = FakeMacChannel();
    now = DateTime(2026, 11, 25, 9);
    syncs = 0;
    drains = 0;
    hold = null;
  });

  test('start syncs at once, again after an hour, not at 59 minutes', () async {
    final r = runtime();
    await r.start();
    expect(syncs, 1);
    expect(drains, 1, reason: 'widget taps go out with the sync');
    now = now.add(const Duration(minutes: 59));
    await r.tick();
    expect(syncs, 1);
    now = now.add(const Duration(minutes: 1));
    await r.tick();
    expect(syncs, 2);
    r.stop();
  });

  test('waking from sleep syncs at once and the hour starts again from then', () async {
    final r = runtime();
    await r.start();
    now = now.add(const Duration(minutes: 30));
    channel.send(const MacEvent('wake'));
    await pumpEventQueue();
    expect(syncs, 2);
    now = now.add(const Duration(minutes: 30)); // 60 min after start, 30 after the wake
    await r.tick();
    expect(syncs, 2);
    now = now.add(const Duration(minutes: 30));
    await r.tick();
    expect(syncs, 3);
    r.stop();
  });

  test('the network coming back syncs at once', () async {
    final net = StreamController<bool>.broadcast();
    final r = runtime(networkUp: net.stream);
    await r.start();
    net.add(true);
    await pumpEventQueue();
    expect(syncs, 2);
    r.stop();
    await net.close();
  });

  test('two triggers at the same moment run one sync', () async {
    final net = StreamController<bool>.broadcast();
    final r = runtime(networkUp: net.stream);
    await r.start();
    hold = Completer<void>();
    channel.send(const MacEvent('wake'));
    net.add(true);
    await pumpEventQueue();
    expect(syncs, 2);
    hold!.complete();
    await pumpEventQueue();
    expect(syncs, 2);
    r.stop();
    await net.close();
  });

  test('jobs run at start and every 5 minutes, and a throwing job does not stop the others', () async {
    final bad = CountingJob(throws: true), good = CountingJob();
    final r = runtime(jobs: [bad, good]);
    await r.start();
    expect((bad.runs, good.runs), (1, 1));
    now = now.add(const Duration(minutes: 4));
    await r.tick();
    expect(good.runs, 1);
    now = now.add(const Duration(minutes: 1));
    await r.tick();
    expect((bad.runs, good.runs), (2, 2));
    r.stop();
  });

  test('start registers Hearth as a login item', () async {
    final r = runtime();
    await r.start();
    expect(channel.calls, contains('registerLoginItem'));
    r.stop();
  });

  test("the habits refresh job asks the dashboard for today, so another device's taps show on the Mac within minutes", () async {
    final d = FakeDashboard();
    final deps = fakeDeps(d.handle, platform: AppPlatform.macos);
    final job = HabitsRefreshJob(deps.habits);
    await job.step();
    await job.step();
    expect(d.todayCalls, 2);
  });
}

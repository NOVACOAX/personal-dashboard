import 'dart:async';

import 'package:fake_async/fake_async.dart';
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
  late bool online;
  Completer<void>? hold;

  /// How long a sync takes on the clock (the first address timing out before the home network answers).
  var syncTakes = Duration.zero;
  final logged = <String>[];

  MacRuntime runtime({List<MacJob> jobs = const [], List<MacJob> quickJobs = const [], Stream<bool>? networkUp, Duration limit = const Duration(minutes: 2)}) =>
      MacRuntime(
        channel: channel,
        sync: () async {
          syncs++;
          now = now.add(syncTakes);
          if (hold != null) await hold!.future;
          return online;
        },
        drainWidgets: () async => drains++,
        now: () => now,
        jobs: jobs,
        quickJobs: quickJobs,
        networkUp: networkUp,
        limit: limit,
        log: logged.add,
        ticker: false,
      );

  setUp(() {
    channel = FakeMacChannel();
    now = DateTime(2026, 11, 25, 9);
    syncs = 0;
    drains = 0;
    online = true;
    hold = null;
    syncTakes = Duration.zero;
    logged.clear();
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

  test('the habits refresh runs every 2 minutes, even when the sync at start took a while, so a glass from the web shows within 5', () async {
    final runs = <DateTime>[];
    final quick = _RecordingJob(() => runs.add(now));
    syncTakes = const Duration(seconds: 9);
    final start = now;
    final r = runtime(quickJobs: [quick]);
    await r.start();
    // The ticker keeps the phase it was started with: every 30 seconds from the start.
    for (var i = 1; i <= 40; i++) {
      now = start.add(Duration(seconds: 30 * i));
      await r.tick();
    }
    final gaps = [for (var i = 1; i < runs.length; i++) runs[i].difference(runs[i - 1])];
    expect(runs.first, start, reason: 'at start, not after the sync');
    expect(gaps.every((g) => g <= const Duration(minutes: 2)), isTrue, reason: '$gaps');
    expect(runs.length, greaterThanOrEqualTo(10));
    r.stop();
  });

  test('a sync that never finishes is given up after its limit: the habits refresh and later syncs still run', () async {
    final quick = CountingJob(), slow = CountingJob();
    hold = Completer<void>(); // never completes, like a request lost across a sleep
    final r = runtime(quickJobs: [quick], jobs: [slow], limit: const Duration(milliseconds: 20));
    final started = r.start();
    await pumpEventQueue();
    expect(syncs, 1);
    expect(quick.runs, 1, reason: 'the refresh does not wait for the sync');
    await started;
    expect(logged.single, contains('sync'));
    hold = null;
    now = now.add(const Duration(minutes: 2));
    await r.tick();
    expect(quick.runs, 2);
    expect(syncs, 2, reason: 'a given-up sync counts as failed: a new one runs in 2 minutes instead of joining it');
    channel.send(const MacEvent('wake'));
    await pumpEventQueue();
    expect(syncs, 3);
    r.stop();
  });

  test('a job that never finishes is given up after its limit and runs again next time', () async {
    final stuck = _RecordingJob(() {}, hang: true);
    final r = runtime(quickJobs: [stuck], limit: const Duration(milliseconds: 20));
    await r.start();
    now = now.add(const Duration(minutes: 2));
    await r.tick();
    expect(stuck.calls, 2);
    r.stop();
  });

  test('a sync that found no dashboard (just woken, the Wi-Fi not back yet) is tried again in 2 minutes, not in an hour', () async {
    online = false;
    final r = runtime();
    await r.start();
    expect(syncs, 1);
    now = now.add(const Duration(minutes: 1, seconds: 30));
    await r.tick();
    expect(syncs, 1);
    online = true;
    now = now.add(const Duration(seconds: 30));
    await r.tick();
    expect(syncs, 2);
    now = now.add(const Duration(minutes: 30));
    await r.tick();
    expect(syncs, 2, reason: 'back to hourly once it answered');
    r.stop();
  });

  test('ticks that overlap a running refresh do not stack another one', () async {
    final gate = Completer<void>();
    final quick = _RecordingJob(() {}, wait: gate.future);
    final r = runtime(quickJobs: [quick]);
    final started = r.start();
    await pumpEventQueue();
    now = now.add(const Duration(minutes: 2));
    unawaited(r.tick());
    await pumpEventQueue();
    expect(quick.calls, 1);
    gate.complete();
    await started;
    r.stop();
  });

  test('the presence lane runs every 60 s on the 30-s ticker and a hung ping does not hold up the sync', () async {
    final hung = Completer<void>();
    var pings = 0;
    final ping = _FnJob(() async {
      pings++;
      if (pings == 2) await hung.future;
    });
    final rt = MacRuntime(
      channel: channel,
      sync: () async {
        syncs++;
        return true;
      },
      drainWidgets: () async {},
      now: () => now,
      presenceJobs: [ping],
      ticker: false,
      log: logged.add,
    );
    await rt.start();
    expect(pings, 1);
    now = now.add(const Duration(seconds: 30));
    await rt.tick();
    expect(pings, 1);
    now = now.add(const Duration(seconds: 30));
    // The second ping hangs: the tick doesn't wait for it past its 20-s limit, and the sync an hour on still runs.
    unawaited(rt.tick());
    await Future<void>.delayed(Duration.zero);
    expect(pings, 2);
    now = now.add(const Duration(hours: 1));
    await rt.syncNow();
    expect(syncs, 2);
    rt.stop();
  });

  test('a ping that hangs is given up after 20 s and the next minute pings again', () {
    fakeAsync((fa) {
      var pings = 0;
      final rt = MacRuntime(
        channel: channel,
        sync: () async => true,
        drainWidgets: () async {},
        now: () => now,
        presenceJobs: [_FnJob(() async {
          pings++;
          if (pings == 1) await Completer<void>().future;
        })],
        ticker: false,
        log: logged.add,
      );
      unawaited(rt.start());
      fa.elapse(const Duration(seconds: 21));
      expect(logged.where((l) => l.contains('still running after 20 s')), hasLength(1));
      now = now.add(const Duration(seconds: 60));
      unawaited(rt.tick());
      fa.flushMicrotasks();
      expect(pings, 2);
      rt.stop();
    });
  });

  test('the onTick hooks run on every tick, and one that throws stops neither the others nor the tick', () async {
    final seen = <String>[];
    final rt = MacRuntime(
      channel: channel,
      sync: () async => true,
      drainWidgets: () async {},
      now: () => now,
      onTick: [
        () async => throw StateError('boom'),
        () async => seen.add('eye'),
      ],
      ticker: false,
      log: logged.add,
    );
    await rt.start();
    await rt.tick();
    now = now.add(const Duration(seconds: 30));
    await rt.tick();
    expect(seen, ['eye', 'eye']);
    expect(logged.where((l) => l.contains('tick')), hasLength(1));
    rt.stop();
  });
}

class _RecordingJob implements MacJob {
  _RecordingJob(this.onStep, {this.hang = false, this.wait});
  final void Function() onStep;
  final bool hang;
  final Future<void>? wait;
  var calls = 0;

  @override
  Future<void> step() async {
    calls++;
    onStep();
    if (hang) await Completer<void>().future;
    if (wait != null) await wait;
  }
}

class _FnJob implements MacJob {
  _FnJob(this.fn);
  final Future<void> Function() fn;
  @override
  Future<void> step() => fn();
}

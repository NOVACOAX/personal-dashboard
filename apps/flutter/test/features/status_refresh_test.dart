import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/features/status/status_screen.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

import '../support/fakes.dart';

final _at = DateTime.utc(2026, 11, 29, 13, 44);

SyncReport _report({required bool ok}) => SyncReport(at: _at, items: [
      CollectorReport(key: 'usage', label: 'Screen time', at: _at, ok: ok, summary: ok ? 'Sent 776 sessions' : '', problem: ok ? null : 'Usage access is off', action: ok ? null : 'usage_access'),
    ]);

/// A sync whose runs end when the test says so.
class _SlowSync extends FakeSync {
  Completer<SyncReport>? pendingRun;
  @override
  Future<SyncReport>? get running => pendingRun?.future;
  @override
  Future<SyncReport> syncNow(Config c) async {
    runs++;
    return report = _report(ok: true);
  }
}

void main() {
  Future<void> open(WidgetTester t, FakeSync sync) async {
    final deps = fakeDeps((r) async => http.Response('{}', 200), sync: sync);
    await t.pumpWidget(MaterialApp(home: StatusScreen(deps: deps, config: testConfig)));
    await t.pump();
  }

  testWidgets('a sync already running when the page opens shows its result when it ends', (t) async {
    final sync = _SlowSync()..report = _report(ok: false);
    sync.pendingRun = Completer<SyncReport>();
    await open(t, sync);
    expect(find.text('Off'), findsOneWidget);
    expect(find.text('Syncing…'), findsOneWidget);
    sync.report = _report(ok: true);
    sync.pendingRun!.complete(sync.report);
    sync.pendingRun = null;
    await t.pumpAndSettle();
    expect(find.text('Off'), findsNothing);
    expect(find.text('OK'), findsOneWidget);
    expect(sync.runs, 0, reason: 'it waited for the running sync, not started another');
  });

  testWidgets('back from the Permissions page with something off, it syncs again', (t) async {
    final sync = _SlowSync()..report = _report(ok: false);
    await open(t, sync);
    await t.pumpAndSettle();
    await t.tap(find.text('Permissions'));
    await t.pumpAndSettle();
    await t.tap(find.text('Continue'));
    await t.pumpAndSettle();
    expect(sync.runs, 1);
    expect(find.text('OK'), findsOneWidget);
  });

  testWidgets('back in Hearth (from Settings) with something off, it syncs again; with nothing off, it does not', (t) async {
    final sync = _SlowSync()..report = _report(ok: false);
    await open(t, sync);
    await t.pumpAndSettle();
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(sync.runs, 1);
    expect(find.text('OK'), findsOneWidget);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(sync.runs, 1);
  });
}

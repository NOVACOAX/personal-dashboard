import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/features/status/status_screen.dart';
import 'package:personal_dashboard/sync/sync_runner.dart';

import '../support/fakes.dart';

final iosConfig = testConfig.withUrls([Uri.parse('https://a.ts.net:10000')]);

void main() {
  testWidgets("the iPhone's Sync screen shows when Hearth must be re-signed", (t) async {
    final health = FakeHealth()..expiresAt = DateTime(2026, 11, 30, 14, 45).millisecondsSinceEpoch ~/ 1000;
    final deps = fakeDeps((r) async => http.Response('{}', 200), health: health, platform: AppPlatform.ios);
    await t.pumpWidget(MaterialApp(home: StatusScreen(deps: deps, config: iosConfig)));
    await t.pumpAndSettle();
    expect(find.text("Hearth's signature"), findsOneWidget);
    expect(find.text('Signed until Mon 30 Nov, 14:45. Re-sign from the Mac with the iPhone plugged in or on the same Wi-Fi.'), findsOneWidget);
  });

  testWidgets('offline on the iPhone, the Sync screen says to turn Tailscale on', (t) async {
    final sync = FakeSync()..report = SyncReport(at: DateTime(2026, 11, 23, 10), items: const [], offline: true);
    final deps = fakeDeps((r) async => throw http.ClientException('down'), sync: sync, platform: AppPlatform.ios);
    await t.pumpWidget(MaterialApp(home: StatusScreen(deps: deps, config: iosConfig)));
    await t.pumpAndSettle();
    expect(find.text("Can't reach it — turn on Tailscale"), findsOneWidget);
  });

  testWidgets('Android has no signature card', (t) async {
    final deps = fakeDeps((r) async => http.Response('{}', 200));
    await t.pumpWidget(MaterialApp(home: StatusScreen(deps: deps, config: iosConfig)));
    await t.pumpAndSettle();
    expect(find.text("Hearth's signature"), findsNothing);
  });
}

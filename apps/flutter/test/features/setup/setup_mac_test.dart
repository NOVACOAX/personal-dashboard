import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/features/setup/permissions_screen.dart';
import 'package:personal_dashboard/features/setup/setup_screen.dart';

import '../../support/fakes.dart';

void main() {
  testWidgets('setup on the Mac has the paste field and no Scan button', (t) async {
    final deps = fakeDeps((r) async => http.Response('{"device":{"id":3,"name":"hearth-mac"}}', 200), platform: AppPlatform.macos);
    await t.pumpWidget(MaterialApp(home: SetupScreen(deps: deps)));
    await t.pumpAndSettle();
    expect(find.text('Connect this Mac to your dashboard'), findsOneWidget);
    expect(find.text('Scan code'), findsNothing);
    expect(find.byType(TextField), findsOneWidget);
    await t.enterText(find.byType(TextField), '{"v":1,"urls":["https://a.ts.net:10000","http://192.168.1.10:8790"],"token":"pd_x","name":"hearth-mac"}');
    await t.tap(find.widgetWithText(FilledButton, 'Connect'));
    await t.pumpAndSettle();
    expect(find.text('Connected as hearth-mac, via Tailscale'), findsOneWidget);
  });

  testWidgets('permissions on the Mac shows no Health or Usage rows', (t) async {
    final health = FakeHealth();
    final deps = fakeDeps((r) async => http.Response('{}', 200), platform: AppPlatform.macos, health: health);
    await t.pumpWidget(MaterialApp(home: PermissionsScreen(deps: deps, firstRun: true, onDone: (_) {})));
    await t.pumpAndSettle();
    for (final s in ['Usage access', 'Health Connect', 'Apple Health', 'Live app tracking']) {
      expect(find.text(s), findsNothing);
    }
    expect(find.textContaining('Settings › Sync'), findsOneWidget);
    expect(health.requested, 0);
  });
}

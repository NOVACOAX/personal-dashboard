import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/features/setup/setup_screen.dart';

import '../support/fakes.dart';

const code = '{"v":1,"urls":["https://a.ts.net:10000","http://192.168.1.10:8790"],"token":"pd_x","name":"android"}';

Future<void> open(WidgetTester t, AppDeps deps) async {
  await t.pumpWidget(MaterialApp(home: SetupScreen(deps: deps)));
  await t.pumpAndSettle();
}

Future<void> paste(WidgetTester t, String text) async {
  await t.tap(find.text('Paste instead'));
  await t.pumpAndSettle();
  await t.enterText(find.byType(TextField), text);
  await t.tap(find.widgetWithText(FilledButton, 'Connect'));
  await t.pumpAndSettle();
}

void main() {
  testWidgets('pasting a valid code calls whoami and moves to permissions', (t) async {
    final configs = MemoryConfigStore();
    final asked = <Uri>[];
    final deps = fakeDeps((r) async {
      asked.add(r.url);
      return http.Response('{"device":{"id":3,"name":"android"}}', 200);
    }, configs: configs);
    await open(t, deps);
    expect(find.text('Connect this phone to your dashboard'), findsOneWidget);
    await paste(t, code);
    expect(asked.single.toString(), 'https://a.ts.net:10000/api/app/whoami');
    expect(find.text('Connected'), findsOneWidget);
    expect(find.text('Connected as android, via Tailscale'), findsOneWidget);
    expect(configs.saved!.token, 'pd_x');
    expect(configs.saved!.installId, 'install-1');
    await t.tap(find.text('Continue'));
    await t.pumpAndSettle();
    expect(find.text('What to collect'), findsOneWidget);
  });

  testWidgets('says when it connected over the home network', (t) async {
    final deps = fakeDeps((r) async {
      if (r.url.host == 'a.ts.net') throw http.ClientException('no route');
      return http.Response('{"device":{"id":3,"name":"android"}}', 200);
    });
    await open(t, deps);
    await paste(t, code);
    expect(find.text('Connected as android, via home Wi-Fi'), findsOneWidget);
  });

  testWidgets('an invalid code says so and stays on the sheet', (t) async {
    var calls = 0;
    await open(t, fakeDeps((r) async {
      calls++;
      return http.Response('{}', 200);
    }));
    await paste(t, 'hello');
    expect(find.text("That isn't a dashboard code"), findsOneWidget);
    expect(calls, 0);
  });

  testWidgets('a refused token says to make a new one', (t) async {
    final configs = MemoryConfigStore();
    await open(t, fakeDeps((r) async => http.Response('{"statusMessage":"Invalid token"}', 401), configs: configs));
    await paste(t, code);
    expect(find.text("The dashboard didn't accept this token — make a new one in Settings"), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
    expect(configs.saved, isNull);
  });

  testWidgets('an unreachable dashboard says to check the connection', (t) async {
    await open(t, fakeDeps((r) async => throw http.ClientException('down')));
    await paste(t, code);
    expect(find.text("Couldn't reach the dashboard. Check Tailscale or your Wi-Fi."), findsOneWidget);
  });

  testWidgets('a bare token says to use the whole code from a new token', (t) async {
    await open(t, fakeDeps((r) async => http.Response('{}', 200)));
    await paste(t, 'pd_8f2cAbc');
    expect(find.text('That is only the token. Scan the QR code, or paste the text under it, from a new token.'), findsOneWidget);
  });

  group('on the iPhone', () {
    testWidgets('only the Tailscale address is tried, and an unreachable one says to turn Tailscale on', (t) async {
      final asked = <Uri>[];
      await open(t, fakeDeps((r) async {
        asked.add(r.url);
        throw http.ClientException('no route');
      }, platform: AppPlatform.ios));
      await paste(t, code);
      expect(asked.map((u) => u.host).toSet(), {'a.ts.net'});
      expect(find.text('Turn on Tailscale to reach your dashboard'), findsOneWidget);
    });

    testWidgets('the permissions are Apple Health and Live app tracking, not Usage access', (t) async {
      await open(t, fakeDeps((r) async => http.Response('{"device":{"id":3,"name":"iphone"}}', 200), platform: AppPlatform.ios));
      await paste(t, code);
      await t.tap(find.text('Continue'));
      await t.pumpAndSettle();
      expect(find.text('What to collect'), findsOneWidget);
      expect(find.text('The iPhone asks for your OK. You can change these any time.'), findsOneWidget);
      expect(find.text('Apple Health'), findsOneWidget);
      expect(find.text('Not asked yet — steps, heart rate, weight, workouts'), findsOneWidget);
      expect(find.text('Live app tracking'), findsOneWidget);
      expect(find.text('Usage access'), findsNothing);
      expect(find.text('Health Connect'), findsNothing);
    });
  });
}

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/features/home/resign_banner.dart';

void main() {
  // The free Apple account's profile: signed Mon 23 Nov 14:45, ends Mon 30 Nov 14:45 (phone time).
  final expires = DateTime(2026, 11, 30, 14, 45);

  test('hidden until 2 days before, then names the day', () {
    expect(resignText(expires, DateTime(2026, 11, 24, 9), AppPlatform.ios), isNull);
    expect(resignText(expires, DateTime(2026, 11, 27, 23, 59), AppPlatform.ios), isNull);
    expect(resignText(expires, DateTime(2026, 11, 28, 0, 1), AppPlatform.ios),
        (text: 'Hearth stops working on Mon 30 Nov — re-sign it from the Mac', urgent: false));
    expect(resignText(expires, DateTime(2026, 11, 29, 20), AppPlatform.ios)!.text, 'Hearth stops working on Mon 30 Nov — re-sign it from the Mac');
  });

  test('on the last day it says the time, and is urgent', () {
    expect(resignText(expires, DateTime(2026, 11, 30, 9), AppPlatform.ios),
        (text: 'Hearth stops working today at 14:45 — re-sign it from the Mac', urgent: true));
  });

  test('on Android, or with no expiry known, it never shows', () {
    expect(resignText(expires, DateTime(2026, 11, 30, 9), AppPlatform.android), isNull);
    expect(resignText(null, DateTime(2026, 11, 30, 9), AppPlatform.ios), isNull);
  });

  testWidgets('the banner shows the text and How opens the steps', (t) async {
    await t.pumpWidget(MaterialApp(home: Scaffold(body: ResignBanner(expiresAt: expires, now: DateTime(2026, 11, 28, 10), platform: AppPlatform.ios))));
    expect(find.text('Hearth stops working on Mon 30 Nov — re-sign it from the Mac'), findsOneWidget);
    await t.tap(find.text('How'));
    await t.pumpAndSettle();
    expect(find.textContaining('ios_resign.sh'), findsOneWidget);
    expect(find.textContaining('keeps its data'), findsOneWidget);
  });

  testWidgets('nothing is drawn when it is not time yet', (t) async {
    await t.pumpWidget(MaterialApp(home: Scaffold(body: ResignBanner(expiresAt: expires, now: DateTime(2026, 11, 24, 10), platform: AppPlatform.ios))));
    expect(find.byType(Card), findsNothing);
    expect(find.textContaining('Hearth stops'), findsNothing);
  });
}

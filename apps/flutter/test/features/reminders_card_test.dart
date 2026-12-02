import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/features/status/reminders_card.dart';
import 'package:personal_dashboard/mac/reminder_listener.dart';
import 'package:personal_dashboard/mac/reminder_status.dart';

void main() {
  final now = DateTime(2026, 12, 2, 14);
  const on = ReminderStatus(quiet: false, eyeOn: true, everyMin: 20, resetAwayMin: 5);
  final opened = <String>[];

  Future<void> pump(WidgetTester t, {ListenerState state = ListenerState.listening, String? auth = 'authorized', ReminderStatus status = on, DateTime? nextAt}) =>
      t.pumpWidget(MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: RemindersCard(
              listener: state,
              notifications: auth,
              status: status,
              nextEyeBreak: nextAt,
              now: now,
              onOpenDashboardSettings: () => opened.add('dashboard'),
              onOpenNotificationSettings: () => opened.add('system'),
            ),
          ),
        ),
      ));

  setUp(opened.clear);

  testWidgets('titled Reminders, listening, allowed, next eye break in 12 min', (t) async {
    await pump(t, nextAt: now.add(const Duration(minutes: 12)));
    expect(find.text('Reminders'), findsOneWidget);
    expect(find.text('Listening for reminders'), findsOneWidget);
    expect(find.text('Allowed'), findsOneWidget);
    expect(find.text('Next in 12 min'), findsOneWidget);
  });

  testWidgets("no kind: says so, and Open Settings opens the dashboard's Settings › Reminders", (t) async {
    await pump(t, state: ListenerState.noKind);
    expect(find.text("Set this Mac's kind in Settings › Reminders"), findsOneWidget);
    await t.tap(find.text('Open Settings'));
    expect(opened, ['dashboard']);
  });

  testWidgets('not set up, and failing', (t) async {
    await pump(t, state: ListenerState.notSetUp);
    expect(find.text("Reminders aren't set up on the server"), findsOneWidget);
    await pump(t, state: ListenerState.failing);
    expect(find.text("Can't reach ntfy — retrying"), findsOneWidget);
    expect(find.text('Open Settings'), findsNothing);
  });

  testWidgets('notifications turned off: the line and Open System Settings', (t) async {
    await pump(t, auth: 'denied');
    expect(find.text('Turned off — allow Hearth in System Settings › Notifications'), findsOneWidget);
    await t.tap(find.text('Open System Settings'));
    expect(opened, ['system']);
  });

  testWidgets('eye breaks: paused for quiet hours until 09:00, and off', (t) async {
    await pump(t,
        status: ReminderStatus(quiet: true, reason: 'quiet hours', until: DateTime(2026, 12, 3, 9), eyeOn: true, everyMin: 20, resetAwayMin: 5));
    expect(find.text('Paused: quiet hours until 09:00'), findsOneWidget);
    await pump(t, status: const ReminderStatus(quiet: false, eyeOn: false, everyMin: 20, resetAwayMin: 5));
    expect(find.text('Off'), findsOneWidget);
  });
}

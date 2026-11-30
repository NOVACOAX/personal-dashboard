import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/app/shell.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/features/reading/timer_screen.dart';

import '../habits/fake_dashboard.dart';
import '../support/fakes.dart';

final config = Config(urls: [Uri.parse('https://a.ts.net:10000')], token: 'pd_x', deviceName: 'android', installId: 'install-1');

void main() {
  late FakeDashboard d;
  late AppDeps deps;
  late DateTime clock;

  setUp(() async {
    d = FakeDashboard();
    clock = DateTime(2026, 11, 23, 10, 0);
    deps = fakeDeps(d.handle, clock: () => clock);
    await deps.habits.refresh();
  });

  Future<void> show(WidgetTester t) async {
    await t.pumpWidget(MaterialApp(home: TimerScreen(deps: deps, config: config)));
    await t.pumpAndSettle();
  }

  testWidgets('opened from the library, the timer has a way back (the Mac and iPhone have no back key)', (t) async {
    await t.pumpWidget(MaterialApp(
      home: Builder(builder: (context) => TextButton(
            onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => TimerScreen(deps: deps, config: config))),
            child: const Text('Library'),
          )),
    ));
    await t.tap(find.text('Library'));
    await t.pumpAndSettle();
    expect(find.byType(TimerScreen), findsOneWidget);
    await t.tap(find.byTooltip('Back'));
    await t.pumpAndSettle();
    expect(find.byType(TimerScreen), findsNothing);
  });

  testWidgets('as the first screen, the timer shows no back button', (t) async {
    await show(t);
    expect(find.byTooltip('Back'), findsNothing);
  });

  testWidgets('start runs offline with a ticking clock', (t) async {
    await show(t);
    expect(find.text('The Overstory'), findsOneWidget);
    d.online = false;
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    expect(find.text('0:00:00'), findsOneWidget);
    clock = clock.add(const Duration(minutes: 1, seconds: 5));
    await t.pump(const Duration(seconds: 1));
    expect(find.text('0:01:05'), findsOneWidget);
    expect(find.text('Started 10:00 at page 212'), findsOneWidget);
  });

  testWidgets('pause and resume keep the time without the pause', (t) async {
    await show(t);
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    clock = clock.add(const Duration(minutes: 10));
    await t.tap(find.text('Pause'));
    await t.pumpAndSettle();
    clock = clock.add(const Duration(minutes: 5));
    await t.pump(const Duration(seconds: 1));
    expect(find.text('0:10:00'), findsOneWidget);
    await t.tap(find.text('Resume'));
    await t.pumpAndSettle();
    clock = clock.add(const Duration(minutes: 2));
    await t.pump(const Duration(seconds: 1));
    expect(find.text('0:12:00'), findsOneWidget);
  });

  testWidgets('stop opens the page sheet; Save sends the page', (t) async {
    await show(t);
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    clock = clock.add(const Duration(minutes: 42));
    await t.tap(find.text('Stop'));
    await t.pumpAndSettle();
    expect(find.text('Which page did you reach in The Overstory?'), findsOneWidget);
    expect(find.text('You read for 42 min, from page 212.'), findsOneWidget);
    await t.enterText(find.widgetWithText(TextField, 'Page'), '248');
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    await deps.habits.sync();
    await t.pumpAndSettle();
    expect(d.timer, isNull);
    expect(d.requests.where((r) => r == 'POST /api/reading/timer/stop'), hasLength(2));
    expect(find.text('Start'), findsOneWidget);
  });

  testWidgets('the page can be neither before the start nor past the book\'s last page', (t) async {
    await show(t);
    d.online = false;
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    await t.tap(find.text('Stop'));
    await t.pumpAndSettle();
    await t.enterText(find.widgetWithText(TextField, 'Page'), '301');
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    expect(find.text('The Overstory has 300 pages'), findsOneWidget);
    await t.enterText(find.widgetWithText(TextField, 'Page'), '200');
    await t.tap(find.text('Save'));
    await t.pumpAndSettle();
    expect(find.text("It can't be before page 212"), findsOneWidget);
  });

  testWidgets('"Later" keeps the page question for the next launch', (t) async {
    await show(t);
    await t.tap(find.text('Start'));
    await t.pumpAndSettle();
    await t.tap(find.text('Stop'));
    await t.pumpAndSettle();
    await t.tap(find.text('Later'));
    await t.pumpAndSettle();
    expect(find.text('Which page did you reach in The Overstory?'), findsNothing);
    // The app opens again: the shell asks at once.
    await t.pumpWidget(const SizedBox());
    await t.pumpWidget(MaterialApp(home: MainShell(deps: deps, config: config)));
    await t.pumpAndSettle();
    expect(find.text('Which page did you reach in The Overstory?'), findsOneWidget);
  });

  testWidgets('a start refused because a timer was already running says so and shows that timer', (t) async {
    await t.pumpWidget(MaterialApp(home: MainShell(deps: deps, config: config)));
    await t.pumpAndSettle();
    await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text('Reading')));
    await t.pumpAndSettle();
    // Started on the web meanwhile; the phone doesn't know yet.
    d.timer = {'bookId': 3, 'title': 'Piranesi', 'startedAt': '2026-11-23T06:58:00.000Z', 'startPage': 64, 'pausedAt': null, 'needsPage': false};
    // The library lists the paper books being read, each with its own Start (build 5).
    await t.tap(find.text('Start').first);
    await t.pumpAndSettle();
    expect(find.text('A timer was already running for Piranesi'), findsOneWidget);
    expect(find.text('Started 09:58 at page 64'), findsOneWidget);
    await t.pump(const Duration(seconds: 10));
  });

  testWidgets('the widget\'s Stop opens the app, stops the timer and asks the page', (t) async {
    await deps.habits.startTimer(2, 'The Overstory', startPage: 212);
    await deps.habits.syncing;
    final launched = fakeDeps(d.handle, clock: () => clock, launchedFrom: Uri.parse('homewidget://timer/stop'));
    await launched.habits.refresh();
    await t.pumpWidget(MaterialApp(home: MainShell(deps: launched, config: config)));
    await t.pumpAndSettle();
    expect(find.text('Which page did you reach in The Overstory?'), findsOneWidget);
    expect(d.timer!['needsPage'], isTrue);
  });

  testWidgets('a widget link is handled once, and never for another timer', (t) async {
    await deps.habits.startTimer(2, 'The Overstory', startPage: 212);
    await deps.habits.syncing;
    final startedMs = DateTime.parse(d.timer!['startedAt'] as String).millisecondsSinceEpoch;
    // A Stop link from an older timer: ignored.
    final stale = fakeDeps(d.handle, clock: () => clock, launchedFrom: Uri.parse('homewidget://timer/stop?t=${startedMs - 60000}'));
    await stale.habits.refresh();
    await t.pumpWidget(MaterialApp(home: MainShell(deps: stale, config: config)));
    await t.pumpAndSettle();
    expect(d.timer!['needsPage'], isFalse);
    // This timer's link works once; the same link again (Android re-delivers it after a restart) does nothing.
    final link = Uri.parse('homewidget://timer/stop?t=$startedMs');
    final first = fakeDeps(d.handle, clock: () => clock, launchedFrom: link, db: stale.habits.db);
    await first.habits.refresh();
    await t.pumpWidget(const SizedBox());
    await t.pumpWidget(MaterialApp(home: MainShell(deps: first, config: config)));
    await t.pumpAndSettle();
    expect(find.text('Which page did you reach in The Overstory?'), findsOneWidget);
    await t.tap(find.text('Later'));
    await t.pumpAndSettle();
    expect(await first.habits.linkHandled(link), isTrue);
  });

  testWidgets('books show their cover art', (t) async {
    final dir = Directory.systemTemp.createTempSync('covers');
    final withCovers = fakeDeps(d.handle, clock: () => clock, coverDir: dir);
    await t.runAsync(() async {
      await withCovers.habits.refresh();
      await withCovers.habits.covers.file('/api/images/openlibrary/1');
    });
    await t.pumpWidget(MaterialApp(home: TimerScreen(deps: withCovers, config: config)));
    await t.pumpAndSettle();
    // Reading the cover file is real disk work.
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
    await t.pump();
    expect(find.byType(Image), findsOneWidget);
    dir.deleteSync(recursive: true);
  });

  testWidgets('a timer stopped on the web leaves the phone within half a minute while Reading is open, and on return to the app', (t) async {
    await deps.habits.startTimer(2, 'The Overstory', startPage: 212);
    await deps.habits.syncing;
    await t.pumpWidget(MaterialApp(home: MainShell(deps: deps, config: config)));
    await t.pumpAndSettle();
    await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text('Reading')));
    await t.pumpAndSettle();
    // The Reading tab is the library (build 5): a running timer is its paper-books row.
    expect(find.text('Book timer running'), findsOneWidget);
    d.timer = null; // stopped on the web
    await t.pump(const Duration(seconds: 31));
    await t.pumpAndSettle();
    expect(find.text('Book timer running'), findsNothing);
    expect(find.text('Start'), findsWidgets);
    // Started on the web while the phone is in the background: back in the app, it shows.
    d.timer = {'bookId': 3, 'title': 'Piranesi', 'startedAt': '2026-11-23T06:58:00.000Z', 'startPage': 64, 'pausedAt': null, 'needsPage': false};
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await t.pumpAndSettle();
    expect(find.text('Piranesi'), findsOneWidget);
  });

  testWidgets('the book picked in the Reading tab is the widget\'s book, before any timer', (t) async {
    await show(t);
    // Nothing picked yet: the first book of "Reading now" is the widget's.
    expect((await deps.habits.lastBook())?.title, 'The Overstory');
    await t.tap(find.text('Piranesi'));
    await t.pumpAndSettle();
    expect((await deps.habits.lastBook())?.title, 'Piranesi');
    // Back in the tab later, the pick is kept.
    await t.pumpWidget(const SizedBox());
    await show(t);
    final radio = t.widget<RadioGroup<int>>(find.byType(RadioGroup<int>));
    expect(radio.groupValue, 3);
  });
}

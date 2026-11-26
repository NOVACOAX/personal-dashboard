import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/features/reading/downloads_screen.dart';
import 'package:personal_dashboard/features/reading/library_screen.dart';

import '../../habits/fake_dashboard.dart';
import '../../reader/fake_kavita.dart';
import '../../support/fakes.dart';

final config = Config(urls: [Uri.parse('https://a.ts.net:10000')], token: 'pd_x', deviceName: 'android', installId: 'install-1');

void main() {
  late FakeDashboard d;
  late FakeKavitaDashboard k;
  late AppDeps deps;

  setUp(() async {
    d = FakeDashboard();
    k = FakeKavitaDashboard();
    deps = fakeDeps((http.Request r) async => await k.maybe(r) ?? await d.handle(r), clock: () => DateTime(2026, 11, 26, 20, 40));
    await deps.habits.refresh();
  });

  Future<void> show(WidgetTester t) async {
    await t.binding.setSurfaceSize(const Size(412, 2400));
    addTearDown(() => t.binding.setSurfaceSize(null));
    await t.pumpWidget(MaterialApp(home: LibraryScreen(deps: deps, config: config)));
    await t.pumpAndSettle();
  }

  testWidgets('Continue reading first, then the Kavita books, then paper books with the timer', (t) async {
    await show(t);
    final cont = t.getTopLeft(find.text('Continue reading')).dy;
    final kavita = t.getTopLeft(find.text('Kavita')).dy;
    final paper = t.getTopLeft(find.text('Paper books')).dy;
    expect(cont < kavita && kavita < paper, isTrue);
    expect(find.descendant(of: find.byKey(const Key('continue')), matching: find.text('Stay Out of the Basement')), findsOneWidget);
    expect(find.text('A Lie in Church'), findsWidgets);
    expect(find.text('Goosebumps'), findsOneWidget);
    expect(find.text('The Overstory'), findsOneWidget);
    expect(find.text('Start'), findsOneWidget);
  });

  testWidgets('Kavita books show their covers', (t) async {
    final dir = Directory.systemTemp.createTempSync('covers');
    final withCovers = fakeDeps((http.Request r) async => await k.maybe(r) ?? await d.handle(r), clock: () => DateTime(2026, 11, 26, 20, 40), coverDir: dir);
    await t.runAsync(() async {
      await withCovers.habits.refresh();
      await withCovers.reader.covers.file('/api/images/kavita-volume/18');
    });
    await t.pumpWidget(MaterialApp(home: LibraryScreen(deps: withCovers, config: config)));
    await t.pumpAndSettle();
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
    await t.pump();
    expect(find.byType(Image), findsWidgets);
    dir.deleteSync(recursive: true);
  });

  testWidgets('a book that is not EPUB or PDF says Read in Kavita', (t) async {
    await show(t);
    expect(find.text('Saga, Vol. 1'), findsOneWidget);
    expect(find.text('Read in Kavita'), findsOneWidget);
  });

  testWidgets('offline, the library shows what it had', (t) async {
    await show(t);
    k.online = false;
    d.online = false;
    await t.pumpWidget(const SizedBox());
    await show(t);
    expect(find.text('Stay Out of the Basement'), findsWidgets);
    expect(find.text('Goosebumps'), findsOneWidget);
  });

  testWidgets('a series opens its books', (t) async {
    await show(t);
    await t.tap(find.text('Goosebumps'));
    await t.pumpAndSettle();
    expect(find.text('Welcome to Dead House'), findsOneWidget);
    expect(find.text('Monster Blood'), findsOneWidget);
  });

  testWidgets('hold a book for its sheet; a downloaded book shows it, and is in Settings › Downloads', (t) async {
    k.pages[18] = {for (var p = 0; p < 23; p++) p: '<div><p>Page $p</p></div>'};
    await show(t);
    expect(find.byTooltip('Not downloaded'), findsWidgets);
    await t.longPress(find.text('Stay Out of the Basement').last);
    for (var i = 0; i < 20 && find.text('Download').evaluate().isEmpty; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump(const Duration(milliseconds: 50));
    }
    expect(find.text('Download'), findsOneWidget);
    Navigator.of(t.element(find.text('Download'))).pop();
    await t.pumpAndSettle();
    final book = (await t.runAsync(() => deps.reader.library.cached()))!.firstWhere((b) => b.bookId == 102);
    await t.runAsync(() => deps.reader.download(book));
    for (var i = 0; i < 10; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump();
    }
    expect(find.byTooltip('Downloaded'), findsOneWidget);
    await t.pumpWidget(MaterialApp(home: DownloadsScreen(deps: deps)));
    for (var i = 0; i < 40 && find.byType(CircularProgressIndicator).evaluate().isNotEmpty; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump();
    }
    expect(find.text('1 book on this device'), findsOneWidget);
    expect(find.text('Stay Out of the Basement'), findsOneWidget);
  });
}

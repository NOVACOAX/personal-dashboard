import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/reader/epub/epub_reader_screen.dart';
import 'package:personal_dashboard/reader/models.dart';

import '../../habits/fake_dashboard.dart';
import '../../reader/fake_kavita.dart';
import '../../reader/fake_surface.dart';
import '../../support/fakes.dart';

const book = LibraryBook(bookId: 101, title: 'Welcome to Dead House', source: 'kavita', kavitaSeriesId: 1, kavitaVolumeId: 20, libraryId: 1, chapterIds: [20], format: 'epub', pages: 20);

/// Lets real disk work (the book store) and the screen move on together until [done].
///
/// The book store's files are real I/O, which only moves on in real time (`runAsync`), while the screen runs in the
/// test's fake time. How long that I/O takes depends on the machine's load: the whole suite runs files in parallel,
/// and a fixed budget of real time (as here before) ran out in about a third of full runs. So this waits for what
/// the test is about to check; [limit] only stops a test that would never get there, and its expectations then say
/// what didn't happen.
Future<void> until(WidgetTester t, bool Function() done, {Duration limit = const Duration(seconds: 10)}) async {
  final waited = Stopwatch()..start();
  while (!done() && waited.elapsed < limit) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await t.pump(const Duration(milliseconds: 20));
  }
}

bool spinnerGone() => find.byType(CircularProgressIndicator).evaluate().isEmpty;
bool shown(Finder f) => f.evaluate().isNotEmpty;

void main() {
  late FakeKavitaDashboard k;
  late AppDeps deps;
  late FakeReaderSurface surface;
  late List<ReaderPosition> positions;

  setUp(() {
    k = FakeKavitaDashboard();
    k.pages[20] = {for (var p = 0; p < 20; p++) p: '<div class="calibre"><div><p>Page $p.</p><p>Second paragraph.</p></div></div>'};
    k.progress[20] = {'volumeId': 20, 'chapterId': 20, 'pageNum': 3, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': '//body/div[1]/p[2]', 'lastModifiedUtc': '2026-11-25T19:00:00'};
    deps = fakeDeps((http.Request r) async => await k.maybe(r) ?? await FakeDashboard().handle(r), clock: () => DateTime(2026, 11, 26, 20, 40));
    surface = FakeReaderSurface();
    positions = [];
  });

  Future<void> open(WidgetTester t) async {
    await t.pumpWidget(MaterialApp(home: EpubReaderScreen(deps: deps, book: book, surface: surface, onPosition: positions.add)));
    // The spinner turns until the WebView says it's ready and the first page is in; the book store's files are real
    // disk work.
    await t.pump();
    expect(spinnerGone(), isFalse);
    surface.emit({'type': 'ready'});
    await until(t, spinnerGone);
    await t.pumpAndSettle();
  }

  testWidgets('opens at Kavita\'s place: page 3\'s HTML, at its paragraph, scrolling by default', (t) async {
    await open(t);
    final call = surface.of('open').single;
    expect(call, startsWith('Hearth.open([{"page":3,"html":"<div class=\\"calibre\\"><div><p>Page 3.</p>'));
    expect(call, contains('"mode":"scroll"'));
    expect(call, endsWith('{"page":3,"xpath":"//body/div[1]/p[2]"})'));
  });

  testWidgets('reaching the end of a page loads the next one under it', (t) async {
    await open(t);
    surface.emit({'type': 'edge', 'dir': 'next', 'page': 3});
    await until(t, () => surface.of('append').isNotEmpty);
    expect(surface.of('append').single, startsWith('Hearth.append(4,"<div class=\\"calibre\\"><div><p>Page 4.</p>'));
    surface.emit({'type': 'edge', 'dir': 'prev', 'page': 3});
    await until(t, () => surface.of('prepend').isNotEmpty);
    expect(surface.of('prepend').single, startsWith('Hearth.prepend(2,'));
  });

  testWidgets('the last page has no next', (t) async {
    await open(t);
    surface.emit({'type': 'edge', 'dir': 'next', 'page': 19});
    await t.pumpAndSettle();
    expect(surface.of('append'), isEmpty);
    expect(surface.of('noMore').single, 'Hearth.noMore("next")');
  });

  testWidgets('a position from reader.js is the user\'s place in the book', (t) async {
    await open(t);
    surface.emit({'type': 'position', 'page': 4, 'xpath': '//body/div[1]/p[1]', 'progress': .2});
    await t.pumpAndSettle();
    expect(positions.last, isA<ReaderPosition>().having((p) => p.page, 'page', 4).having((p) => p.bookScrollId, 'xpath', '//body/div[1]/p[1]').having((p) => p.deliberateBack, 'back', false));
    expect([positions.last.seriesId, positions.last.volumeId, positions.last.chapterId, positions.last.libraryId], [1, 20, 20, 1]);
  });

  testWidgets('the bars come with a tap in the middle; contents jumps back on purpose', (t) async {
    await open(t);
    surface.emit({'type': 'position', 'page': 4, 'xpath': '//body/div[1]/p[1]', 'progress': .2});
    await t.pumpAndSettle();
    expect(find.byTooltip('Contents'), findsNothing);
    surface.emit({'type': 'tap', 'zone': 'middle'});
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Contents'));
    await t.pumpAndSettle();
    final placesBefore = positions.length;
    await t.tap(find.text('Start'));
    await until(t, () => positions.length > placesBefore);
    await t.pumpAndSettle();
    expect(surface.of('open').last, contains('"page":0'));
    expect(positions.last.page, 0);
    expect(positions.last.deliberateBack, isTrue);
  });

  testWidgets('places go to Kavita; closing the reader logs the session for the dashboard', (t) async {
    var clock = DateTime(2026, 11, 26, 20, 40);
    deps = fakeDeps((http.Request r) async => await k.maybe(r) ?? await FakeDashboard().handle(r), clock: () => clock);
    await open(t);
    surface.emit({'type': 'position', 'page': 4, 'xpath': '//body/div[1]/p[1]', 'progress': .2});
    await t.pumpAndSettle();
    expect(k.saved.last, containsPair('pageNum', 4));
    clock = clock.add(const Duration(minutes: 3));
    surface.emit({'type': 'activity'});
    await t.pumpAndSettle();
    await t.pumpWidget(const SizedBox());
    await t.pumpAndSettle();
    // Sent at once (it would wait in the outbox offline), exactly once by its client id.
    final log = k.ingested.values.single;
    expect(log, containsPair('chapterId', 20));
    expect(log, containsPair('format', 'epub'));
    expect(DateTime.parse(log['endAt'] as String).difference(DateTime.parse(log['startAt'] as String)), const Duration(minutes: 3));
  });

  testWidgets('offline, a place waits for Kavita and goes when the book is opened again', (t) async {
    await open(t);
    k.online = false;
    surface.emit({'type': 'position', 'page': 6, 'xpath': '//body/div[1]/p[1]', 'progress': 0});
    await t.pumpAndSettle();
    expect((await deps.reader.queue.pending()).single.page, 6);
    k.online = true;
    await t.pumpWidget(const SizedBox());
    surface = FakeReaderSurface();
    await open(t);
    expect(await deps.reader.queue.pending(), isEmpty);
    expect(k.saved.where((s) => s['pageNum'] == 6), hasLength(1));
  });

  testWidgets('select text, pick green: Kavita gets the highlight and it shows at once; tap it to delete', (t) async {
    await open(t);
    surface.emit({'type': 'selection', 'page': 3, 'xPath': '//body/div[1]/p[1]', 'endingXPath': '//body/div[1]/p[2]', 'text': 'Page 3. Second', 'rect': {'x': 20, 'y': 200, 'w': 200, 'h': 40}});
    await until(t, () => shown(find.byTooltip('Green')));
    final drawsBefore = surface.of('draw').length;
    await t.tap(find.byTooltip('Green'));
    await until(t, () => surface.of('draw').length > drawsBefore);
    final made = k.annotations.values.single;
    expect([made['selectedSlotIndex'], made['pageNumber'], made['xPath'], made['endingXPath'], made['selectedText']], [1, 3, '//body/div[1]/p[1]', '//body/div[1]/p[2]', 'Page 3. Second']);
    expect(surface.of('draw').last, contains('"color":"green"'));
    expect(surface.of('clearSelection'), isNotEmpty);
    surface.emit({'type': 'tapHighlight', 'id': '${made['id']}'});
    await until(t, () => shown(find.byTooltip('Delete')));
    await t.tap(find.byTooltip('Delete'));
    await until(t, () => surface.of('remove').isNotEmpty);
    expect(k.annotations, isEmpty);
    expect(surface.of('remove').single, 'Hearth.remove("${made['id']}")');
  });

  testWidgets('a highlight in the list jumps to its place on purpose', (t) async {
    k.annotations[7] = {'id': 7, 'chapterId': 20, 'volumeId': 20, 'seriesId': 1, 'libraryId': 1, 'pageNumber': 1, 'xPath': '//body/div[1]/p[2]', 'endingXPath': '//body/div[1]/p[2]', 'selectedText': 'Second paragraph.', 'selectedSlotIndex': 0};
    await open(t);
    expect(surface.of('colors').last, contains('"7":"blue"'));
    surface.emit({'type': 'tap', 'zone': 'middle'});
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Highlights'));
    await until(t, () => shown(find.text('Second paragraph.')));
    await t.pumpAndSettle();
    final placesBefore = positions.length;
    await t.tap(find.text('Second paragraph.'));
    await until(t, () => positions.length > placesBefore);
    await t.pumpAndSettle();
    expect(surface.of('open').last, endsWith('{"page":1,"xpath":"//body/div[1]/p[2]"})'));
    expect(positions.last.deliberateBack, isTrue);
  });

  testWidgets('a picture in the page comes from Kavita through the dashboard, inlined; a missing one is left out', (t) async {
    k.pages[20]![3] = '<div><svg><image xlink:href="/api/kavita/api/Book/20/book-resources?file=cover.jpeg"/></svg><img src="/api/kavita/api/Book/20/book-resources?file=gone.png"></div>';
    k.resources['20/cover.jpeg'] = [255, 216, 255];
    await open(t);
    final call = surface.of('open').single;
    expect(call, contains('xlink:href=\\"data:image/jpeg;base64,${base64Encode([255, 216, 255])}\\"'));
    expect(call, isNot(contains('gone.png')));
    expect(call, isNot(contains('/api/kavita')));
  });
}

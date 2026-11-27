import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/app/deps.dart';
import 'package:personal_dashboard/reader/models.dart';
import 'package:personal_dashboard/reader/pdf/pdf_reader_screen.dart';

import '../../habits/fake_dashboard.dart';
import '../../reader/fake_kavita.dart';
import '../../support/fakes.dart';

const book = LibraryBook(bookId: 104, title: 'A Lie in Church', source: 'kavita', kavitaSeriesId: 2, kavitaVolumeId: 63, libraryId: 1, chapterIds: [64], format: 'pdf', pages: 347);
final pdfBytes = [37, 80, 68, 70, 45, 49];

/// The PDF view, faked (pdfium isn't in tests): what it was given, and a way to turn its pages.
class FakePdfSurface implements PdfSurface {
  Uint8List? data;
  int? initialPage;
  void Function(int)? onPage;
  VoidCallback? onActivity;
  final goneTo = <int>[];
  @override
  Widget build(BuildContext context, PdfView v) {
    data = v.data;
    initialPage = v.initialPage;
    onPage = v.onPage;
    onActivity = v.onActivity;
    return const SizedBox.expand();
  }

  @override
  void goTo(int page) => goneTo.add(page);
}

Future<void> settle(WidgetTester t) async {
  for (var i = 0; i < 40; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
    await t.pump(const Duration(milliseconds: 20));
    if (i > 6 && find.byType(CircularProgressIndicator).evaluate().isEmpty) return;
  }
}

void main() {
  late FakeKavitaDashboard k;
  late AppDeps deps;
  late FakePdfSurface surface;
  late DateTime clock;
  late Directory books;

  setUp(() {
    k = FakeKavitaDashboard();
    k.resources['pdf/64'] = pdfBytes;
    k.progress[64] = {'volumeId': 63, 'chapterId': 64, 'pageNum': 12, 'seriesId': 2, 'libraryId': 1, 'bookScrollId': null, 'lastModifiedUtc': '2026-11-25T19:00:00'};
    clock = DateTime(2026, 11, 26, 21, 0);
    books = Directory.systemTemp.createTempSync('books');
    deps = fakeDeps((http.Request r) async => await k.maybe(r) ?? await FakeDashboard().handle(r), clock: () => clock, booksDir: books);
    surface = FakePdfSurface();
  });

  Future<void> open(WidgetTester t) async {
    await t.pumpWidget(MaterialApp(home: PdfReaderScreen(deps: deps, book: book, surface: surface)));
    await settle(t);
  }

  testWidgets('opens the PDF from Kavita at Kavita\'s page', (t) async {
    await open(t);
    expect(surface.data, pdfBytes);
    expect(surface.initialPage, 12);
  });

  testWidgets('turning to page 5 sends page 5 to Kavita', (t) async {
    await open(t);
    surface.onPage!(5);
    await settle(t);
    expect(k.saved.last, containsPair('pageNum', 5));
    expect(k.saved.last, containsPair('chapterId', 64));
  });

  testWidgets('closing logs a PDF session for the dashboard', (t) async {
    await open(t);
    surface.onPage!(13);
    clock = clock.add(const Duration(minutes: 4));
    surface.onActivity!();
    await t.pumpWidget(const SizedBox());
    await settle(t);
    final log = k.ingested.values.single;
    expect(log, containsPair('format', 'pdf'));
    expect([log['startPage'], log['endPage'], log['pagesRead']], [12, 13, 1]);
  });

  testWidgets('offline, a downloaded PDF opens where this device left it', (t) async {
    await t.runAsync(() => deps.reader.download(book));
    await open(t);
    surface.onPage!(40);
    await settle(t);
    await t.pumpWidget(const SizedBox());
    k.online = false;
    surface = FakePdfSurface();
    await open(t);
    expect(surface.data, pdfBytes);
    expect(surface.initialPage, 40);
  });
}

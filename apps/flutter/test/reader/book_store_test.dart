import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/reader/epub/page_loader.dart';
import 'package:personal_dashboard/reader/kavita_api.dart';
import 'package:personal_dashboard/reader/models.dart';
import 'package:personal_dashboard/reader/offline/book_store.dart';

import 'fake_kavita.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');
const book = LibraryBook(bookId: 101, title: 'Welcome to Dead House', source: 'kavita', kavitaSeriesId: 1, kavitaVolumeId: 20, libraryId: 1, chapterIds: [20], format: 'epub', pages: 3);
const res = '/api/kavita/api/Book/20/book-resources?file=';

void main() {
  late FakeKavitaDashboard k;
  late KavitaApi kavita;
  late Directory dir;
  late BookStore store;

  setUp(() {
    k = FakeKavitaDashboard();
    // chapter-info says 20 pages; this book has 3 (the fake answers the fixture), so the pages come from the test.
    k.pages[20] = {
      0: '<div><svg><image xlink:href="${res}cover.jpeg"/></svg></div>',
      1: '<div><style>@font-face{src:url(${res}fonts%2Fa.woff2)}</style><p>One.</p><img src="${res}images%2Fmap.png"></div>',
      2: '<div><p>Two.</p></div>',
    };
    k.resources['20/cover.jpeg'] = [1, 1, 1];
    k.resources['20/fonts/a.woff2'] = [2, 2];
    k.resources['20/images/map.png'] = [3];
    kavita = KavitaApi(() async => Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: MockClient(k.handle)));
    dir = Directory.systemTemp.createTempSync('books');
    store = BookStore(dir);
  });
  tearDown(() => dir.deleteSync(recursive: true));

  test('a book downloads its pages, their pictures and fonts, and its contents; only then is it downloaded', () async {
    final seen = <double>[];
    expect(await store.isDownloaded(20), isFalse);
    await store.download(book, kavita, pages: 3, onProgress: seen.add);
    expect(await store.isDownloaded(20), isTrue);
    expect(await store.pageHtml(20, 1), contains('<p>One.</p>'));
    expect(await store.resource(20, 'images/map.png'), [3]);
    expect(await store.resource(20, 'fonts/a.woff2'), [2, 2]);
    expect(await store.resource(20, 'cover.jpeg'), [1, 1, 1]);
    expect((await store.toc(20))!.single.title, 'Start');
    expect(await store.info(20), isNotNull);
    expect(seen.last, 1.0);
    expect(seen, orderedEquals([...seen]..sort()));
  });

  test('an interrupted download carries on without fetching again what it saved', () async {
    k.online = true;
    var calls = 0;
    final failing = KavitaApi(() async => Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: MockClient((r) async {
      if (r.url.path.contains('book-page') && r.url.queryParameters['page'] == '2' && calls++ == 0) throw Exception('network gone');
      return k.handle(r);
    })));
    await expectLater(store.download(book, failing, pages: 3), throwsA(anything));
    expect(await store.isDownloaded(20), isFalse);
    final before = k.requests.length;
    await store.download(book, failing, pages: 3);
    expect(await store.isDownloaded(20), isTrue);
    final again = k.requests.sublist(before).where((r) => r.contains('book-page') || r.contains('book-resources')).toList();
    expect(again, ['GET /api/kavita/api/Book/20/book-page?page=2']);
  });

  test('a picture missing from the download is left out offline and fetched when online again', () async {
    k.resources.remove('20/images/map.png');
    await store.download(book, kavita, pages: 3);
    expect(await store.isDownloaded(20), isTrue);
    expect(await store.missing(20), ['images/map.png']);
    // Offline: the page still opens, the picture left out.
    k.online = false;
    final offline = PageLoader(kavita, store: store);
    final html = await offline.page(20, 1);
    expect(html, contains('<p>One.</p>'));
    expect(html, contains(missingPicture));
    expect(html, isNot(contains('/api/kavita')));
    // Online again, the next opening fetches and keeps it.
    k.online = true;
    k.resources['20/images/map.png'] = [9];
    await PageLoader(kavita, store: store).page(20, 1);
    expect(await store.resource(20, 'images/map.png'), [9]);
    expect(await store.missing(20), isEmpty);
  });

  test('pages opened while reading are kept, and the next three are fetched ahead', () async {
    final loader = PageLoader(kavita, store: store, pages: 3);
    await loader.page(20, 0);
    await loader.ahead;
    expect(await store.pageHtml(20, 0), isNotNull);
    expect(await store.pageHtml(20, 2), isNotNull);
    expect(await store.isDownloaded(20), isFalse);
  });

  test('remove frees the space', () async {
    await store.download(book, kavita, pages: 3);
    expect(await store.bytesUsed(), greaterThan(0));
    await store.remove(20);
    expect(await store.isDownloaded(20), isFalse);
    expect(await store.bytesUsed(), 0);
  });

  test('a PDF downloads as its file', () async {
    k.resources['pdf/64'] = [37, 80, 68, 70];
    const pdf = LibraryBook(bookId: 104, title: 'A Lie in Church', source: 'kavita', kavitaSeriesId: 2, chapterIds: [64], format: 'pdf', pages: 347);
    await store.download(pdf, kavita, pages: 347);
    expect(await store.pdf(64), [37, 80, 68, 70]);
    expect(await store.isDownloaded(64), isTrue);
  });

  test('online, a page comes fresh from Kavita (its highlights now) and replaces the kept copy; offline, the kept copy', () async {
    await store.savePage(20, 2, '<div><p>Two.</p></div>');
    k.pages[20]![2] = '<div><p><app-epub-highlight id="epub-highlight-9">Two.</app-epub-highlight></p></div>';
    final html = await PageLoader(kavita, store: store).page(20, 2);
    expect(html, contains('epub-highlight-9'));
    expect(await store.pageHtml(20, 2), contains('epub-highlight-9'));
    k.online = false;
    expect(await PageLoader(kavita, store: store).page(20, 2), contains('epub-highlight-9'));
  });
}

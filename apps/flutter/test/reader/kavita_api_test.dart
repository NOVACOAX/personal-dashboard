import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/reader/kavita_api.dart';
import 'package:personal_dashboard/reader/models.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');
String fixture(String name) => File('test/fixtures/kavita/$name').readAsStringSync();

void main() {
  late List<http.Request> seen;
  late KavitaApi kavita;
  http.Response Function(http.Request r) answer = (_) => http.Response('{}', 200);

  setUp(() {
    seen = [];
    answer = (_) => http.Response('{}', 200);
    final client = MockClient((r) async {
      seen.add(r);
      return answer(r);
    });
    kavita = KavitaApi(() async => Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client));
  });

  test('page asks the pass-through for Kavita\'s book-page and returns the HTML as it came', () async {
    final html = fixture('book-page.html');
    answer = (_) => http.Response.bytes(utf8.encode(html), 200, headers: {'content-type': 'text/plain; charset=utf-8'});
    expect(await kavita.page(12, 3), html);
    expect(seen.single.url.toString(), 'https://a.ts.net:10000/api/kavita/api/Book/12/book-page?page=3');
    expect(seen.single.headers['authorization'], 'Bearer pd_x');
  });

  test('saveProgress posts Kavita\'s ProgressDto fields', () async {
    final p = ReaderPosition(seriesId: 1, volumeId: 20, chapterId: 20, libraryId: 1, page: 3, bookScrollId: '//body/div[1]/blockquote[3]', at: DateTime.utc(2026, 11, 26, 10, 41));
    await kavita.saveProgress(p);
    expect(seen.single.method, 'POST');
    expect(seen.single.url.path, '/api/kavita/api/Reader/progress');
    expect(jsonDecode(seen.single.body), {'volumeId': 20, 'chapterId': 20, 'pageNum': 3, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': '//body/div[1]/blockquote[3]'});
  });

  test('getProgress reads Kavita\'s answer; no progress yet is null', () async {
    answer = (_) => http.Response(fixture('progress.json'), 200);
    final p = await kavita.getProgress(20);
    expect(p!.page, 3);
    expect(p.bookScrollId, '//body/div[1]/blockquote[3]');
    expect(seen.single.url.toString(), endsWith('/api/kavita/api/Reader/get-progress?chapterId=20'));
    answer = (_) => http.Response(jsonEncode({'volumeId': 0, 'chapterId': 20, 'pageNum': 0, 'seriesId': 0, 'libraryId': 0, 'bookScrollId': null, 'lastModifiedUtc': '0001-01-01T00:00:00'}), 200);
    expect(await kavita.getProgress(20), isNull);
  });

  test('chapterInfo, bookInfo and the table of contents', () async {
    answer = (r) => http.Response(fixture(r.url.path.endsWith('chapter-info') ? 'chapter-info.json' : r.url.path.endsWith('book-info') ? 'book-info.json' : 'chapters.json'), 200);
    final info = await kavita.chapterInfo(20);
    expect([info.pages, info.format, info.seriesId, info.volumeId, info.libraryId, info.title], [20, 'epub', 1, 20, 1, 'Welcome to Dead House']);
    final book = await kavita.bookInfo(20);
    expect([book.title, book.pages, book.format], ['Welcome to Dead House', 20, 'epub']);
    final toc = await kavita.chapters(20);
    expect(toc.single.title, 'Start');
    expect(toc.single.page, 0);
  });

  test('a book resource is fetched by its file name, as bytes', () async {
    answer = (_) => http.Response.bytes([1, 2, 3], 200, headers: {'content-type': 'image/jpeg'});
    expect(await kavita.resource(20, 'OEBPS/images/a b.jpg'), [1, 2, 3]);
    expect(seen.single.url.queryParameters, {'file': 'OEBPS/images/a b.jpg'});
    expect(seen.single.url.path, '/api/kavita/api/Book/20/book-resources');
  });

  test('annotations: list, create, update and delete', () async {
    final mine = jsonDecode(fixture('annotation.json')) as Map<String, dynamic>;
    http.Response json(Object o) => http.Response.bytes(utf8.encode(jsonEncode(o)), 200, headers: {'content-type': 'application/json; charset=utf-8'});
    answer = (r) => r.method == 'GET' ? json([mine]) : r.method == 'POST' ? json({...mine, 'id': 41}) : http.Response('', 200);
    final list = await kavita.annotations(20);
    expect(list.single.id, 3);
    expect(list.single.selectedSlotIndex, 0);
    expect(list.single.note, 'A test here');
    final made = await kavita.createAnnotation(Annotation(
      chapterId: 20, volumeId: 20, seriesId: 1, libraryId: 1, pageNumber: 2, xPath: '//body/div[1]/p[2]', endingXPath: '//body/div[1]/p[3]',
      selectedText: 'two words', selectedSlotIndex: 1, comment: 'Mine',
    ));
    expect(made.id, 41);
    final sent = jsonDecode(seen[1].body) as Map<String, dynamic>;
    expect(sent, containsPair('highlightCount', 9));
    expect(sent, containsPair('commentHtml', '<p>Mine</p>'));
    expect(sent, containsPair('ownerUserId', 0));
    await kavita.updateAnnotation(made);
    expect(seen[2].url.path, '/api/kavita/api/Annotation/update');
    await kavita.deleteAnnotation(41);
    expect(seen[3].method, 'DELETE');
    expect(seen[3].url.toString(), endsWith('/api/kavita/api/Annotation?annotationId=41'));
  });

  test('a note is escaped in its HTML', () {
    expect(Annotation.noteHtml('a < b & "c"'), '<p>a &lt; b &amp; &quot;c&quot;</p>');
  });
}

import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

String kavitaFixture(String name) => File('test/fixtures/kavita/$name').readAsStringSync();

/// The dashboard's book list and its Kavita pass-through (`/api/kavita/...`), as Hearth's reader sees them.
/// Goosebumps (series 1) is split into volume books; A Lie in Church (series 2) is one PDF; Saga (series 3) a comic.
class FakeKavitaDashboard {
  bool online = true;
  final requests = <String>[];

  List<Map<String, dynamic>> books = [
    {'id': 101, 'source': 'kavita', 'kavitaSeriesId': 1, 'kavitaLibraryId': 1, 'kavitaVolumeId': 20, 'seriesId': 7, 'seriesIndex': 1, 'seriesTitle': 'Goosebumps', 'title': 'Welcome to Dead House', 'authors': ['R. L. Stine'], 'pages': 20, 'progressPage': null, 'status': 'not-started', 'cover': '/api/images/kavita-volume/20', 'lastReadAt': null},
    {'id': 102, 'source': 'kavita', 'kavitaSeriesId': 1, 'kavitaLibraryId': 1, 'kavitaVolumeId': 18, 'seriesId': 7, 'seriesIndex': 2, 'seriesTitle': 'Goosebumps', 'title': 'Stay Out of the Basement', 'authors': ['R. L. Stine'], 'pages': 23, 'progressPage': 4, 'status': 'reading', 'cover': '/api/images/kavita-volume/18', 'lastReadAt': '2026-11-25T19:00:00.000Z'},
    {'id': 103, 'source': 'kavita', 'kavitaSeriesId': 1, 'kavitaLibraryId': 1, 'kavitaVolumeId': 43, 'seriesId': 7, 'seriesIndex': 3, 'seriesTitle': 'Goosebumps', 'title': 'Monster Blood', 'authors': ['R. L. Stine'], 'pages': 31, 'progressPage': null, 'status': 'not-started', 'cover': null, 'lastReadAt': null},
    {'id': 104, 'source': 'kavita', 'kavitaSeriesId': 2, 'kavitaLibraryId': 1, 'kavitaVolumeId': null, 'seriesId': null, 'seriesIndex': null, 'title': 'A Lie in Church', 'authors': [], 'pages': 347, 'progressPage': 40, 'status': 'reading', 'cover': '/api/images/kavita-series/2', 'lastReadAt': '2026-11-20T19:00:00.000Z'},
    {'id': 105, 'source': 'kavita', 'kavitaSeriesId': 3, 'kavitaLibraryId': 2, 'kavitaVolumeId': null, 'seriesId': null, 'seriesIndex': null, 'title': 'Saga, Vol. 1', 'authors': [], 'pages': 160, 'progressPage': null, 'status': 'not-started', 'cover': null, 'lastReadAt': null},
    {'id': 2, 'source': 'physical', 'kavitaSeriesId': null, 'kavitaLibraryId': null, 'kavitaVolumeId': null, 'title': 'The Overstory', 'authors': ['Richard Powers'], 'pages': 300, 'progressPage': 212, 'status': 'reading', 'cover': '/api/images/openlibrary/1', 'lastReadAt': null},
  ];

  /// Kavita's volumes per series (`/api/Series/volumes`).
  late Map<int, List<Map<String, dynamic>>> volumes = {
    1: [
      for (final v in jsonDecode(kavitaFixture('volumes-goosebumps.json')) as List)
        {...v as Map<String, dynamic>, if (v['id'] == 20) 'pagesRead': 6},
    ],
    2: [
      {'id': 63, 'number': 100000, 'pages': 347, 'pagesRead': 40, 'seriesId': 2, 'avgHoursToRead': 6.0, 'chapters': [{'id': 64, 'pages': 347, 'pagesRead': 40, 'format': 4, 'volumeId': 63, 'titleName': 'A Lie In Church'}]},
    ],
    3: [
      {'id': 70, 'number': 1, 'pages': 160, 'pagesRead': 0, 'seriesId': 3, 'avgHoursToRead': 1.0, 'chapters': [{'id': 71, 'pages': 160, 'pagesRead': 0, 'format': 1, 'volumeId': 70}]},
    ],
  };

  /// Book pages by chapter and page (`book-page`), and resources by chapter and file.
  final pages = <int, Map<int, String>>{};
  final resources = <String, List<int>>{};

  /// Kavita's progress per chapter (`get-progress` / `progress`).
  final progress = <int, Map<String, dynamic>>{};
  final saved = <Map<String, dynamic>>[];

  /// Reading sessions Hearth sent to `/api/ingest/reading`, by client id.
  final ingested = <String, Map<String, dynamic>>{};

  /// Kavita's annotations by id; the next create's answer can be lost after Kavita made it.
  final annotations = <int, Map<String, dynamic>>{};
  var nextAnnotationId = 50;
  bool loseNextCreate = false;

  /// Notes on a book posted through the dashboard (`/api/books/:id/notes`).
  final notes = <Map<String, dynamic>>[];

  /// A progress POST fails with this status (null: it works).
  int? failProgress;

  Future<http.Response?> maybe(http.Request r) async {
    if (!online) throw http.ClientException('offline');
    final p = r.url.path;
    if (!(p == '/api/books' || p == '/api/ingest/reading' || RegExp(r'^/api/books/\d+/notes$').hasMatch(p) || p.startsWith('/api/kavita/') || p.startsWith('/api/images/'))) return null;
    requests.add('${r.method} ${r.url.path}${r.url.hasQuery ? '?${r.url.query}' : ''}');
    final note = RegExp(r'^/api/books/(\d+)/notes$').firstMatch(p);
    if (note != null && r.method == 'POST') {
      notes.add({'bookId': int.parse(note[1]!), ...jsonDecode(r.body) as Map<String, dynamic>});
      return _json({'id': notes.length});
    }
    if (p == '/api/ingest/reading') {
      final body = jsonDecode(r.body) as Map<String, dynamic>;
      ingested[body['clientId'] as String] = body;
      return _json({'ok': true});
    }
    if (p == '/api/books') {
      final f = r.url.queryParameters['format'], st = r.url.queryParameters['status'];
      return _json({'books': [for (final b in books) if ((f == null || (f == 'physical') == (b['source'] == 'physical')) && (st == null || b['status'] == st)) b], 'counts': {}});
    }
    if (p.startsWith('/api/images/')) return http.Response.bytes(base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), 200);
    final k = p.substring('/api/kavita'.length);
    final q = r.url.queryParameters;
    if (k == '/api/Series/volumes') return _json(volumes[int.parse(q['seriesId']!)] ?? []);
    final page = RegExp(r'^/api/Book/(\d+)/book-page$').firstMatch(k);
    if (page != null) {
      final html = pages[int.parse(page[1]!)]?[int.parse(q['page']!)];
      return html == null ? http.Response('{"title":"no page"}', 400) : http.Response.bytes(utf8.encode(html), 200, headers: {'content-type': 'text/plain; charset=utf-8'});
    }
    final res = RegExp(r'^/api/Book/(\d+)/book-resources$').firstMatch(k);
    if (res != null) {
      final b = resources['${res[1]}/${q['file']}'];
      return b == null ? http.Response('missing', 400) : http.Response.bytes(b, 200);
    }
    if (k == '/api/Reader/get-progress') {
      final id = int.parse(q['chapterId']!);
      return _json(progress[id] ?? {'volumeId': 0, 'chapterId': id, 'pageNum': 0, 'seriesId': 0, 'libraryId': 0, 'bookScrollId': null, 'lastModifiedUtc': '0001-01-01T00:00:00'});
    }
    if (k == '/api/Reader/progress' && r.method == 'POST') {
      if (failProgress != null) return http.Response('{"statusMessage":"no"}', failProgress!);
      final body = jsonDecode(r.body) as Map<String, dynamic>;
      saved.add(body);
      progress[body['chapterId'] as int] = {...body, 'lastModifiedUtc': '2026-11-26T10:00:00'};
      return http.Response('', 200);
    }
    if (k == '/api/Reader/pdf') {
      final b = resources['pdf/${q['chapterId']}'];
      return b == null ? http.Response('missing', 400) : http.Response.bytes(b, 200, headers: {'content-type': 'application/pdf'});
    }
    if (k == '/api/Annotation/all') return _json([for (final a in annotations.values) if (a['chapterId'] == int.parse(q['chapterId']!)) a]);
    if (k == '/api/Annotation/create' && r.method == 'POST') {
      final a = {...jsonDecode(r.body) as Map<String, dynamic>, 'id': nextAnnotationId++};
      a.remove('clientId');
      annotations[a['id'] as int] = a;
      if (loseNextCreate) {
        loseNextCreate = false;
        throw http.ClientException('connection reset');
      }
      return _json(a);
    }
    if (k == '/api/Annotation/update' && r.method == 'POST') {
      final a = jsonDecode(r.body) as Map<String, dynamic>;
      annotations[a['id'] as int] = {...annotations[a['id'] as int]!, ...a};
      return _json(annotations[a['id'] as int]!);
    }
    if (k == '/api/Annotation' && r.method == 'DELETE') {
      return annotations.remove(int.parse(q['annotationId']!)) == null ? http.Response('{"title":"no"}', 400) : http.Response('', 200);
    }
    if (k == '/api/Reader/chapter-info' && q['chapterId'] == '64') {
      return _json({'chapterNumber': '-100000', 'volumeId': 63, 'seriesName': 'A Lie In Church', 'seriesFormat': 4, 'seriesId': 2, 'libraryId': 1, 'chapterTitle': 'A Lie in Church', 'pages': 347});
    }
    if (k == '/api/Reader/chapter-info') return _utf8(kavitaFixture('chapter-info.json'));
    if (k.endsWith('/chapters')) return _utf8(kavitaFixture('chapters.json'));
    return http.Response('{"statusMessage":"not faked: $k"}', 404);
  }

  Future<http.Response> handle(http.Request r) async => await maybe(r) ?? http.Response('{"statusMessage":"not found"}', 404);

  static http.Response _json(Object o) => _utf8(jsonEncode(o));
  static http.Response _utf8(String s, [int status = 200]) => http.Response.bytes(utf8.encode(s), status, headers: {'content-type': 'application/json; charset=utf-8'});
}

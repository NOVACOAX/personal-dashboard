import 'dart:convert';

import '../core/api.dart';
import 'models.dart';

/// Kavita as Hearth's reader reaches it: only through the dashboard's allow-listed pass-through
/// (`/api/kavita/<Kavita path>`) with the device token. Hearth never holds a Kavita key. Throws [ApiUnreachable]
/// offline and [ApiException] when the dashboard or Kavita refuse.
class KavitaApi {
  KavitaApi(this._api);
  final Future<Api?> Function() _api;

  static const _base = '/api/kavita/api';

  Future<Api> _a() async {
    final a = await _api();
    if (a == null) throw ApiUnreachable('not connected');
    return a;
  }

  Future<Map<String, dynamic>> _get(String path) async => (await _a()).get('$_base$path');
  Future<List<dynamic>> _list(String path) async {
    final j = await _get(path);
    return (j['data'] as List?) ?? const [];
  }

  Future<BookInfo> bookInfo(int chapterId) async => BookInfo.fromJson(await _get('/Book/$chapterId/book-info'));

  Future<List<TocItem>> chapters(int chapterId) async => [for (final t in await _list('/Book/$chapterId/chapters')) TocItem.fromJson(t as Map<String, dynamic>)];

  /// A page's HTML as Kavita scoped it, with its resource links already pointing at the pass-through.
  Future<String> page(int chapterId, int page) async => (await _a()).text('$_base/Book/$chapterId/book-page?page=$page');

  /// A picture, font or stylesheet the page names (`file` as in its link).
  Future<List<int>> resource(int chapterId, String file) async =>
      (await _a()).bytes('$_base/Book/$chapterId/book-resources?${Uri(queryParameters: {'file': file}).query}', limit: const Duration(seconds: 30));

  /// Kavita's place in the chapter, or null when it has none.
  Future<ReaderPosition?> getProgress(int chapterId) async {
    final j = await _get('/Reader/get-progress?chapterId=$chapterId');
    final modified = DateTime.tryParse('${j['lastModifiedUtc'] ?? ''}');
    if (modified == null || modified.year < 2000) return null;
    return ReaderPosition.fromJson(j);
  }

  Future<void> saveProgress(ReaderPosition p) async => (await _a()).post('$_base/Reader/progress', p.toProgressDto());

  /// The chapter to carry on with in a series.
  Future<int> continuePoint(int seriesId) async => ((await _get('/Reader/continue-point?seriesId=$seriesId'))['id'] as num).toInt();

  Future<ChapterInfo> chapterInfo(int chapterId) async => ChapterInfo.fromJson(await _get('/Reader/chapter-info?chapterId=$chapterId'));

  /// The whole PDF.
  Future<List<int>> pdf(int chapterId) async => (await _a()).bytes('$_base/Reader/pdf?chapterId=$chapterId', limit: const Duration(minutes: 5));

  /// A series' volumes with their chapters (Kavita's `VolumeDto`).
  Future<List<Map<String, dynamic>>> volumes(int seriesId) async => [for (final v in await _list('/Series/volumes?seriesId=$seriesId')) v as Map<String, dynamic>];

  Future<List<Annotation>> annotations(int chapterId) async => [for (final a in await _list('/Annotation/all?chapterId=$chapterId')) Annotation.fromJson(a as Map<String, dynamic>)];

  Future<Annotation> createAnnotation(Annotation a) async => Annotation.fromJson(await (await _a()).post('$_base/Annotation/create', a.toKavita()));

  Future<void> updateAnnotation(Annotation a) async => (await _a()).post('$_base/Annotation/update', a.toKavita());

  Future<void> deleteAnnotation(int id) async => (await _a()).send('DELETE', '$_base/Annotation?annotationId=$id');

  /// For tests and logs.
  static String encode(Object o) => jsonEncode(o);
}

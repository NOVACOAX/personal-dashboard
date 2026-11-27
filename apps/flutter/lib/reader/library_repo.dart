import 'dart:async';
import 'dart:convert';

import '../core/api.dart';
import '../core/kv.dart';
import 'kavita_api.dart';
import 'models.dart';

/// The Reading tab's library: the dashboard's books (`/api/books`, Kavita and paper), each Kavita one with its
/// chapters, format and progress from Kavita's volumes (one call per series). Kept on the phone, so it shows offline.
class LibraryRepo {
  LibraryRepo({required this.api, required this.kavita, required this.kv});
  final Future<Api?> Function() api;
  final KavitaApi kavita;
  final KeyValueStore kv;

  static const cacheKey = 'reader.library';
  static const lastKey = 'reader.last';

  Future<List<LibraryBook>?> cached() async {
    final raw = await kv.get(cacheKey);
    if (raw == null) return null;
    return [for (final b in jsonDecode(raw) as List) LibraryBook.fromJson(b as Map<String, dynamic>)];
  }

  /// The cached library at once (when there is one), then the dashboard's and Kavita's when they answer.
  Stream<List<LibraryBook>> books() async* {
    final c = await cached();
    if (c != null) yield c;
    try {
      final fresh = await _fetch();
      await kv.set(cacheKey, jsonEncode([for (final b in fresh) b.toJson()]));
      yield fresh;
    } on ApiUnreachable {
      if (c == null) yield const [];
    } on ApiException {
      if (c == null) yield const [];
    }
  }

  Future<List<LibraryBook>> _fetch() async {
    final a = await api();
    if (a == null) throw ApiUnreachable('not connected');
    final raw = [for (final b in ((await a.get('/api/books?sort=recent'))['books'] as List?) ?? const []) b as Map<String, dynamic>];
    final volumesBySeries = <int, List<Map<String, dynamic>>>{};
    for (final s in {for (final b in raw) if (b['source'] == 'kavita' && b['kavitaSeriesId'] != null) (b['kavitaSeriesId'] as num).toInt()}) {
      volumesBySeries[s] = await kavita.volumes(s);
    }
    return [for (final b in raw) _book(b, volumesBySeries)];
  }

  static LibraryBook _book(Map<String, dynamic> b, Map<int, List<Map<String, dynamic>>> volumesBySeries) {
    final base = LibraryBook.fromJson({...b, 'bookId': b['id'], 'chapterIds': const [], 'format': b['source'] == 'physical' ? 'paper' : 'other'});
    if (base.isPaper || base.kavitaSeriesId == null) return base;
    final vols = volumesBySeries[base.kavitaSeriesId] ?? const [];
    // A volume book has its volume; a series kept as one book reads its volumes in order.
    final mine = base.kavitaVolumeId != null ? vols.where((v) => v['id'] == base.kavitaVolumeId).toList() : vols;
    final chapters = [for (final v in mine) for (final c in (v['chapters'] as List?) ?? const []) c as Map<String, dynamic>];
    if (chapters.isEmpty) return base;
    final pages = mine.fold<int>(0, (n, v) => n + ((v['pages'] as num?)?.toInt() ?? 0));
    final read = mine.fold<int>(0, (n, v) => n + ((v['pagesRead'] as num?)?.toInt() ?? 0));
    final hours = mine.fold<double>(0, (n, v) => n + ((v['avgHoursToRead'] as num?)?.toDouble() ?? 0));
    return LibraryBook.fromJson({
      ...base.toJson(),
      'chapterIds': [for (final c in chapters) c['id']],
      'format': formatOf(chapters.first['format']),
      'pages': pages > 0 ? pages : base.pages,
      'progressPage': read,
      'hoursToRead': hours > 0 ? hours : null,
    });
  }

  /// Remembers the book opened in Hearth, for "Continue reading".
  Future<void> opened(LibraryBook b) => kv.set(lastKey, '${b.bookId}');

  /// The Kavita book opened last in Hearth, else the newest Kavita book being read; null when there's none.
  Future<LibraryBook?> continueReading(List<LibraryBook> books) async {
    final last = int.tryParse(await kv.get(lastKey) ?? '');
    final opened = books.where((b) => b.bookId == last && b.readable).firstOrNull;
    if (opened != null) return opened;
    final reading = books.where((b) => b.readable && b.status == 'reading').toList()
      ..sort((a, b) => (b.lastReadAt ?? DateTime(0)).compareTo(a.lastReadAt ?? DateTime(0)));
    return reading.firstOrNull;
  }
}

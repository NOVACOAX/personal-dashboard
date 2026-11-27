/// The reader's data: Kavita's shapes as Hearth uses them (checked against the user's Kavita 0.9.1.4 on 2026-11-26,
/// `docs/handoff-kavita-check.md`). Kavita's EPUB pages are 0-based reading-order indexes; its PDF pages are the
/// viewer's page numbers (1-based).
library;

import 'dart:convert';

int _int(Object? v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
String? _str(Object? v) => v is String && v.trim().isNotEmpty ? v : null;

/// Kavita's `*Utc` times come without a zone: they are UTC.
DateTime _utc(Object? v) {
  final s = '${v ?? ''}';
  final zoned = RegExp(r'(Z|[+-]\d\d:?\d\d)$').hasMatch(s);
  return DateTime.tryParse(zoned || s.isEmpty ? s : '${s}Z')?.toUtc() ?? DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);
}

/// Kavita's `MangaFormat`: 3 EPUB, 4 PDF; anything else Hearth doesn't read.
String formatOf(Object? kavitaFormat) => switch (_int(kavitaFormat)) { 3 => 'epub', 4 => 'pdf', _ => 'other' };

/// A place in a chapter, as Kavita's `ProgressDto` holds it.
class ReaderPosition {
  const ReaderPosition({required this.seriesId, required this.volumeId, required this.chapterId, required this.libraryId, required this.page, this.bookScrollId, required this.at, this.deliberateBack = false});
  final int seriesId, volumeId, chapterId, libraryId, page;

  /// The XPath of the first element on screen (EPUB), `//body/div[1]/p[3]` in Kavita's form.
  final String? bookScrollId;

  /// When the user was there (the phone's clock).
  final DateTime at;

  /// The user went back on purpose (the contents, the progress bar, a highlight): this may lower Kavita's page.
  final bool deliberateBack;

  Map<String, dynamic> toProgressDto() => {'volumeId': volumeId, 'chapterId': chapterId, 'pageNum': page, 'seriesId': seriesId, 'libraryId': libraryId, 'bookScrollId': bookScrollId};

  Map<String, dynamic> toJson() => {...toProgressDto(), 'at': at.toUtc().toIso8601String(), 'deliberateBack': deliberateBack};
  static ReaderPosition fromJson(Map<String, dynamic> j) => ReaderPosition(
        seriesId: _int(j['seriesId']), volumeId: _int(j['volumeId']), chapterId: _int(j['chapterId']), libraryId: _int(j['libraryId']),
        page: _int(j['pageNum'] ?? j['page']), bookScrollId: _str(j['bookScrollId']),
        at: _utc(j['at'] ?? j['lastModifiedUtc']),
        deliberateBack: j['deliberateBack'] == true,
      );

  ReaderPosition copyWith({int? page, String? bookScrollId, DateTime? at, bool? deliberateBack}) => ReaderPosition(
        seriesId: seriesId, volumeId: volumeId, chapterId: chapterId, libraryId: libraryId, page: page ?? this.page,
        bookScrollId: bookScrollId ?? this.bookScrollId, at: at ?? this.at, deliberateBack: deliberateBack ?? this.deliberateBack,
      );

  @override
  bool operator ==(Object other) => other is ReaderPosition && other.chapterId == chapterId && other.page == page && other.bookScrollId == bookScrollId && other.deliberateBack == deliberateBack;
  @override
  int get hashCode => Object.hash(chapterId, page, bookScrollId, deliberateBack);
  @override
  String toString() => 'ReaderPosition($chapterId p$page $bookScrollId${deliberateBack ? ' back' : ''})';
}

/// An entry of a book's table of contents (`/api/Book/{id}/chapters`).
class TocItem {
  const TocItem({required this.title, required this.page, this.part, this.children = const []});
  final String title;
  final int page;
  final String? part;
  final List<TocItem> children;
  static TocItem fromJson(Map<String, dynamic> j) => TocItem(
        title: _str(j['title']) ?? '', page: _int(j['page']), part: _str(j['part']),
        children: [for (final c in (j['children'] as List?) ?? const []) TocItem.fromJson(c as Map<String, dynamic>)],
      );
  Map<String, dynamic> toJson() => {'title': title, 'page': page, 'part': part, 'children': [for (final c in children) c.toJson()]};
}

/// `/api/Reader/chapter-info`: what Hearth needs to open a chapter.
class ChapterInfo {
  const ChapterInfo({required this.pages, required this.format, required this.seriesId, required this.volumeId, required this.libraryId, required this.title});
  final int pages, seriesId, volumeId, libraryId;
  final String format;
  final String title;
  static ChapterInfo fromJson(Map<String, dynamic> j) => ChapterInfo(
        pages: _int(j['pages']), format: formatOf(j['seriesFormat']), seriesId: _int(j['seriesId']), volumeId: _int(j['volumeId']),
        libraryId: _int(j['libraryId']), title: _str(j['chapterTitle']) ?? _str(j['title']) ?? _str(j['seriesName']) ?? 'Book',
      );
  Map<String, dynamic> toJson() => {'pages': pages, 'seriesFormat': format == 'epub' ? 3 : format == 'pdf' ? 4 : 0, 'seriesId': seriesId, 'volumeId': volumeId, 'libraryId': libraryId, 'chapterTitle': title};
}

/// `/api/Book/{id}/book-info`.
class BookInfo {
  const BookInfo({required this.title, required this.pages, required this.format, required this.seriesId, required this.volumeId, required this.libraryId});
  final String title, format;
  final int pages, seriesId, volumeId, libraryId;
  static BookInfo fromJson(Map<String, dynamic> j) => BookInfo(
        title: _str(j['bookTitle']) ?? _str(j['seriesName']) ?? 'Book', pages: _int(j['pages']), format: formatOf(j['seriesFormat']),
        seriesId: _int(j['seriesId']), volumeId: _int(j['volumeId']), libraryId: _int(j['libraryId']),
      );
}

/// A Kavita annotation (a highlight, maybe with a note). [id] is Kavita's (null until Kavita has it); [localId] is
/// Hearth's own, kept for one not yet sent.
class Annotation {
  const Annotation({
    this.id, this.localId, required this.chapterId, required this.volumeId, required this.seriesId, required this.libraryId,
    required this.pageNumber, required this.xPath, required this.endingXPath, required this.selectedText, required this.selectedSlotIndex,
    this.comment, this.createdUtc, this.context,
  });
  final int? id;
  final String? localId;
  final int chapterId, volumeId, seriesId, libraryId, pageNumber, selectedSlotIndex;
  final String xPath, endingXPath, selectedText;

  /// The note as plain text.
  final String? comment;
  final String? createdUtc, context;

  String? get note => comment;

  static String noteHtml(String text) => '<p>${text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')}</p>';

  static Annotation fromJson(Map<String, dynamic> j) {
    // Kavita's `comment` is its editor's JSON; the text is `commentPlainText`. Hearth's own come back as plain text.
    final plain = _str(j['commentPlainText']);
    final raw = _str(j['comment']);
    String? fromQuill(String s) {
      try {
        final ops = (jsonDecode(s) as Map)['ops'] as List;
        return _str(ops.map((o) => (o as Map)['insert'] is String ? o['insert'] as String : '').join().trim());
      } on Object {
        return null;
      }
    }

    return Annotation(
      id: j['id'] == null || _int(j['id']) == 0 ? null : _int(j['id']), localId: _str(j['localId']),
      chapterId: _int(j['chapterId']), volumeId: _int(j['volumeId']), seriesId: _int(j['seriesId']), libraryId: _int(j['libraryId']),
      pageNumber: _int(j['pageNumber']), xPath: j['xPath'] as String? ?? '', endingXPath: j['endingXPath'] as String? ?? j['xPath'] as String? ?? '',
      selectedText: j['selectedText'] as String? ?? '', selectedSlotIndex: _int(j['selectedSlotIndex']),
      comment: plain ?? (raw == null ? null : raw.startsWith('{') ? fromQuill(raw) : raw), createdUtc: _str(j['createdUtc']), context: _str(j['context']),
    );
  }

  /// Kavita's `AnnotationDto` for create and update.
  /// Kavita's web reader keeps a note as its editor's document (a Quill delta), so Hearth writes it the same way.
  static String quill(String text) => jsonEncode({'ops': [{'insert': '$text\n'}]});

  Map<String, dynamic> toKavita() => {
        'id': id ?? 0, 'xPath': xPath, 'endingXPath': endingXPath, 'selectedText': selectedText, 'comment': comment == null || comment!.isEmpty ? '' : quill(comment!),
        'commentHtml': comment == null || comment!.isEmpty ? '' : noteHtml(comment!), 'containsSpoiler': false, 'pageNumber': pageNumber,
        'selectedSlotIndex': selectedSlotIndex, 'highlightCount': selectedText.length, 'chapterId': chapterId, 'volumeId': volumeId,
        'seriesId': seriesId, 'libraryId': libraryId, 'ownerUserId': 0, 'likes': const <int>[], 'context': context,
      };

  Map<String, dynamic> toJson() => {...toKavita(), 'id': id, 'localId': localId, 'commentPlainText': comment, 'createdUtc': createdUtc};

  Annotation copyWith({int? id, String? localId, int? selectedSlotIndex, String? comment, bool clearComment = false}) => Annotation(
        id: id ?? this.id, localId: localId ?? this.localId, chapterId: chapterId, volumeId: volumeId, seriesId: seriesId, libraryId: libraryId,
        pageNumber: pageNumber, xPath: xPath, endingXPath: endingXPath, selectedText: selectedText,
        selectedSlotIndex: selectedSlotIndex ?? this.selectedSlotIndex, comment: clearComment ? null : comment ?? this.comment,
        createdUtc: createdUtc, context: context,
      );
}

/// A book in the Reading tab's library: the dashboard's book, with what Kavita says about its chapters.
class LibraryBook {
  const LibraryBook({
    required this.bookId, required this.title, required this.source, this.kavitaSeriesId, this.kavitaVolumeId, this.libraryId,
    this.chapterIds = const [], this.cover, this.format = 'other', this.progressPage, this.pages, this.status = 'not-started',
    this.authors = const [], this.lastReadAt, this.seriesTitle, this.seriesIndex, this.hoursToRead,
  });
  final int bookId;
  final String title;

  /// 'kavita' or 'physical'.
  final String source;
  final int? kavitaSeriesId, kavitaVolumeId, libraryId;

  /// Kavita chapters in reading order (one for most books).
  final List<int> chapterIds;
  final String? cover;

  /// 'epub', 'pdf' or 'other'.
  final String format;
  final int? progressPage, pages;
  final String status;
  final List<String> authors;
  final DateTime? lastReadAt;

  /// A volume of a split series (Goosebumps): the series' name and the volume's number in it.
  final String? seriesTitle;
  final int? seriesIndex;

  /// Kavita's estimate for the whole book.
  final double? hoursToRead;

  bool get isPaper => source == 'physical';
  bool get readable => !isPaper && chapterIds.isNotEmpty && (format == 'epub' || format == 'pdf');
  double get fraction => pages == null || pages == 0 ? 0 : ((progressPage ?? 0) / pages!).clamp(0, 1).toDouble();

  /// Minutes left by Kavita's estimate and the pages left, or null without one.
  int? get minutesLeft {
    if (hoursToRead == null || pages == null || pages == 0) return null;
    return (hoursToRead! * 60 * (1 - fraction)).round();
  }

  static LibraryBook fromJson(Map<String, dynamic> j) => LibraryBook(
        bookId: _int(j['bookId'] ?? j['id']), title: j['title'] as String? ?? 'Book', source: j['source'] as String? ?? 'kavita',
        kavitaSeriesId: j['kavitaSeriesId'] == null ? null : _int(j['kavitaSeriesId']),
        kavitaVolumeId: j['kavitaVolumeId'] == null ? null : _int(j['kavitaVolumeId']),
        libraryId: (j['libraryId'] ?? j['kavitaLibraryId']) == null ? null : _int(j['libraryId'] ?? j['kavitaLibraryId']),
        chapterIds: [for (final c in (j['chapterIds'] as List?) ?? const []) _int(c)], cover: _str(j['cover']),
        format: j['format'] as String? ?? 'other', progressPage: j['progressPage'] == null ? null : _int(j['progressPage']),
        pages: j['pages'] == null ? null : _int(j['pages']), status: j['status'] as String? ?? 'not-started',
        authors: [for (final a in (j['authors'] as List?) ?? const []) '$a'], lastReadAt: DateTime.tryParse('${j['lastReadAt'] ?? ''}'),
        seriesTitle: _str(j['seriesTitle']), seriesIndex: j['seriesIndex'] == null ? null : _int(j['seriesIndex']),
        hoursToRead: (j['hoursToRead'] as num?)?.toDouble(),
      );

  Map<String, dynamic> toJson() => {
        'bookId': bookId, 'title': title, 'source': source, 'kavitaSeriesId': kavitaSeriesId, 'kavitaVolumeId': kavitaVolumeId,
        'libraryId': libraryId, 'chapterIds': chapterIds, 'cover': cover, 'format': format, 'progressPage': progressPage, 'pages': pages,
        'status': status, 'authors': authors, 'lastReadAt': lastReadAt?.toUtc().toIso8601String(), 'seriesTitle': seriesTitle,
        'seriesIndex': seriesIndex, 'hoursToRead': hoursToRead,
      };
}

import 'dart:async';
import 'dart:convert';

import '../../core/api.dart';
import '../kavita_api.dart';
import '../offline/book_store.dart';

/// A transparent pixel: a picture that can't be had is left out, not shown broken.
const missingPicture = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/// The pages of a book, ready for the WebView: Kavita's HTML with every picture, font and stylesheet it names put
/// inline (`data:` URLs), because the WebView can't reach the dashboard itself. A downloaded page or resource
/// ([store]) comes first; one fetched is kept there, and the next three pages are fetched ahead ([pages] known).
class PageLoader {
  PageLoader(this.kavita, {this.store, this.pages});
  final KavitaApi kavita;
  final BookStore? store;

  /// The chapter's page count, for fetching ahead (null: no fetching ahead).
  int? pages;

  final _resources = <String, String>{};

  /// The fetching ahead started by the last page (for tests).
  Future<void>? ahead;

  static final link = RegExp(r'''/api/kavita/api/Book/(\d+)/book-resources\?file=([^"'\s()<>]+)''', caseSensitive: false);
  static String _file(String raw) => Uri.decodeQueryComponent(raw.replaceAll('&amp;', '&'));

  /// The resource files a page names (for its chapter).
  static Iterable<String> filesIn(String html, int chapterId) =>
      {for (final m in link.allMatches(html)) if (int.parse(m[1]!) == chapterId) _file(m[2]!)};

  Future<String> page(int chapterId, int page) async {
    final html = await _html(chapterId, page);
    final n = pages;
    if (store != null && n != null) ahead = _ahead(chapterId, page, n);
    return inline(chapterId, html);
  }

  /// Online, the page comes fresh from Kavita (which puts its current highlights in it) and replaces the kept copy;
  /// the kept copy is for when Kavita can't be reached. Fetching ahead ([fresh] false) only fills gaps.
  Future<String> _html(int chapterId, int page, {bool fresh = true}) async {
    final kept = fresh ? null : await store?.pageHtml(chapterId, page);
    if (kept != null) return kept;
    try {
      final html = await kavita.page(chapterId, page);
      await store?.savePage(chapterId, page, html);
      return html;
    } on ApiUnreachable {
      return await store?.pageHtml(chapterId, page) ?? (throw ApiUnreachable('page $page not downloaded'));
    } on ApiException {
      final copy = await store?.pageHtml(chapterId, page);
      if (copy != null) return copy;
      rethrow;
    }
  }

  Future<void> _ahead(int chapterId, int page, int pages) async {
    for (var p = page + 1; p <= page + 3 && p < pages; p++) {
      try {
        final html = await _html(chapterId, p, fresh: false);
        for (final f in filesIn(html, chapterId)) {
          await _resource(chapterId, f);
        }
      } on Object {
        return; // offline: nothing more ahead
      }
    }
  }

  /// [html] with its resource links replaced by the resources themselves; one that can't be had is left out.
  Future<String> inline(int chapterId, String html) async {
    final files = {for (final m in link.allMatches(html)) (int.parse(m[1]!), _file(m[2]!))};
    for (final (id, file) in files) {
      final key = '$id/$file';
      if (_resources[key]?.isNotEmpty ?? false) continue;
      final bytes = await _resource(id, file);
      _resources[key] = bytes == null ? '' : 'data:${mimeOf(file)};base64,${base64Encode(bytes)}';
    }
    return html.replaceAllMapped(link, (m) {
      final v = _resources['${m[1]}/${_file(m[2]!)}'];
      return v == null || v.isEmpty ? missingPicture : v;
    });
  }

  Future<List<int>?> _resource(int chapterId, String file) async {
    final kept = await store?.resource(chapterId, file);
    if (kept != null) return kept;
    try {
      final bytes = await kavita.resource(chapterId, file);
      await store?.saveResource(chapterId, file, bytes);
      return bytes;
    } on ApiUnreachable {
      return null;
    } on ApiException {
      await store?.markMissing(chapterId, file);
      return null;
    }
  }

  static String mimeOf(String file) {
    final ext = file.split('.').last.toLowerCase().split('?').first;
    return switch (ext) {
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'gif' => 'image/gif',
      'svg' => 'image/svg+xml',
      'webp' => 'image/webp',
      'css' => 'text/css',
      'ttf' => 'font/ttf',
      'otf' => 'font/otf',
      'woff' => 'font/woff',
      'woff2' => 'font/woff2',
      _ => 'application/octet-stream',
    };
  }
}

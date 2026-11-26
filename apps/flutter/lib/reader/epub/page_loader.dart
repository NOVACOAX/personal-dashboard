import 'dart:convert';

import '../../core/api.dart';
import '../kavita_api.dart';

/// A transparent pixel: a picture that can't be had is left out, not shown broken.
const missingPicture = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/// The pages of a book, ready for the WebView: Kavita's HTML with every picture, font and stylesheet it names put
/// inline (`data:` URLs), because the WebView can't reach the dashboard itself.
class PageLoader {
  PageLoader(this.kavita, {this.cached, this.cachedResource});
  final KavitaApi kavita;

  /// A downloaded page or resource (Task 8's store), tried first.
  final Future<String?> Function(int chapterId, int page)? cached;
  final Future<List<int>?> Function(int chapterId, String file)? cachedResource;

  final _resources = <String, String>{};

  static final link = RegExp(r'''/api/kavita/api/Book/(\d+)/book-resources\?file=([^"'\s()<>]+)''', caseSensitive: false);

  Future<String> page(int chapterId, int page) async {
    final html = await cached?.call(chapterId, page) ?? await kavita.page(chapterId, page);
    return inline(chapterId, html);
  }

  /// [html] with its resource links replaced by the resources themselves; one that can't be fetched is left out.
  Future<String> inline(int chapterId, String html) async {
    final files = {for (final m in link.allMatches(html)) (int.parse(m[1]!), Uri.decodeQueryComponent(m[2]!.replaceAll('&amp;', '&')))};
    for (final (id, file) in files) {
      _resources['$id/$file'] ??= await _fetch(id, file) ?? '';
    }
    return html.replaceAllMapped(link, (m) {
      final v = _resources['${m[1]}/${Uri.decodeQueryComponent(m[2]!.replaceAll('&amp;', '&'))}'];
      return v == null || v.isEmpty ? missingPicture : v;
    });
  }

  Future<String?> _fetch(int chapterId, String file) async {
    List<int>? bytes = await cachedResource?.call(chapterId, file);
    if (bytes == null) {
      try {
        bytes = await kavita.resource(chapterId, file);
      } on ApiUnreachable {
        return null;
      } on ApiException {
        return null;
      }
    }
    return 'data:${mimeOf(file)};base64,${base64Encode(bytes)}';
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

import 'dart:convert';
import 'dart:io';

import '../../core/api.dart';
import '../epub/page_loader.dart';
import '../kavita_api.dart';
import '../models.dart';

/// Books kept on the device for reading with no network (build 5 spec §3.5), under `<root>/<chapterId>/`:
/// `pages/<n>.html` (as the dashboard served them), `res/<file>` (pictures, fonts, stylesheets), `chapters.json`,
/// `info.json`, `book.pdf` for a PDF, `missing.json` (resources Kavita couldn't give), and `done`, written last.
/// The book being read keeps the pages opened and the next few here too (not marked done).
class BookStore {
  BookStore(this.root);
  final Directory root;

  Directory _dir(int chapterId) => Directory('${root.path}/$chapterId');
  File _page(int chapterId, int page) => File('${_dir(chapterId).path}/pages/$page.html');
  File _res(int chapterId, String file) => File('${_dir(chapterId).path}/res/${base64Url.encode(utf8.encode(file)).replaceAll('=', '')}');
  File _file(int chapterId, String name) => File('${_dir(chapterId).path}/$name');

  Future<bool> isDownloaded(int chapterId) => _file(chapterId, 'done').exists();

  Future<String?> pageHtml(int chapterId, int page) async {
    final f = _page(chapterId, page);
    return await f.exists() ? f.readAsString() : null;
  }

  Future<List<int>?> resource(int chapterId, String file) async {
    final f = _res(chapterId, file);
    return await f.exists() ? f.readAsBytes() : null;
  }

  Future<List<int>?> pdf(int chapterId) async {
    final f = _file(chapterId, 'book.pdf');
    return await f.exists() ? f.readAsBytes() : null;
  }

  Future<List<TocItem>?> toc(int chapterId) async {
    final f = _file(chapterId, 'chapters.json');
    if (!await f.exists()) return null;
    return [for (final t in jsonDecode(await f.readAsString()) as List) TocItem.fromJson(t as Map<String, dynamic>)];
  }

  Future<ChapterInfo?> info(int chapterId) async {
    final f = _file(chapterId, 'info.json');
    return await f.exists() ? ChapterInfo.fromJson(jsonDecode(await f.readAsString()) as Map<String, dynamic>) : null;
  }

  Future<List<String>> missing(int chapterId) async {
    final f = _file(chapterId, 'missing.json');
    return await f.exists() ? [for (final m in jsonDecode(await f.readAsString()) as List) '$m'] : const [];
  }

  /// Written by whoever fetched it; atomically, so a half-written file never counts as saved.
  Future<void> _write(File f, List<int> bytes) async {
    await f.parent.create(recursive: true);
    final tmp = File('${f.path}.part');
    await tmp.writeAsBytes(bytes, flush: true);
    await tmp.rename(f.path);
  }

  /// A PDF fetched while reading, kept (the book isn't marked downloaded by this).
  Future<void> savePdf(int chapterId, List<int> bytes) => _write(_file(chapterId, 'book.pdf'), bytes);

  Future<void> savePage(int chapterId, int page, String html) => _write(_page(chapterId, page), utf8.encode(html));

  Future<void> saveResource(int chapterId, String file, List<int> bytes) async {
    await _write(_res(chapterId, file), bytes);
    final m = await missing(chapterId);
    if (m.contains(file)) await _write(_file(chapterId, 'missing.json'), utf8.encode(jsonEncode([...m]..remove(file))));
  }

  Future<void> markMissing(int chapterId, String file) async {
    final m = await missing(chapterId);
    if (!m.contains(file)) await _write(_file(chapterId, 'missing.json'), utf8.encode(jsonEncode([...m, file])));
  }

  Future<void> saveInfo(int chapterId, ChapterInfo info, List<TocItem> toc) async {
    await _write(_file(chapterId, 'info.json'), utf8.encode(jsonEncode(info.toJson())));
    await _write(_file(chapterId, 'chapters.json'), utf8.encode(jsonEncode([for (final t in toc) t.toJson()])));
  }

  /// Saves every page, everything they name and the contents (a PDF: its file). Carries on where an interrupted one
  /// stopped; a resource Kavita can't give is noted and fetched later. Throws when the network goes.
  Future<void> download(LibraryBook b, KavitaApi kavita, {int? pages, void Function(double)? onProgress}) async {
    for (final (i, chapterId) in b.chapterIds.indexed) {
      if (await isDownloaded(chapterId)) continue;
      void progress(double inChapter) => onProgress?.call((i + inChapter) / b.chapterIds.length);
      final info = await this.info(chapterId) ?? await kavita.chapterInfo(chapterId);
      final toc = await this.toc(chapterId) ?? await _toc(kavita, chapterId);
      await saveInfo(chapterId, info, toc);
      if (b.format == 'pdf') {
        if (!await _file(chapterId, 'book.pdf').exists()) await _write(_file(chapterId, 'book.pdf'), await kavita.pdf(chapterId));
      } else {
        final n = b.chapterIds.length == 1 ? (pages ?? info.pages) : info.pages;
        for (var p = 0; p < n; p++) {
          var html = await pageHtml(chapterId, p);
          if (html == null) {
            html = await kavita.page(chapterId, p);
            await savePage(chapterId, p, html);
          }
          for (final file in PageLoader.filesIn(html, chapterId)) {
            if (await _res(chapterId, file).exists() || (await missing(chapterId)).contains(file)) continue;
            try {
              await saveResource(chapterId, file, await kavita.resource(chapterId, file));
            } on ApiException {
              await markMissing(chapterId, file);
            }
          }
          progress((p + 1) / n);
        }
      }
      await _write(_file(chapterId, 'done'), const []);
      progress(1);
    }
    onProgress?.call(1);
  }

  static Future<List<TocItem>> _toc(KavitaApi kavita, int chapterId) async {
    try {
      return await kavita.chapters(chapterId);
    } on ApiException {
      return const [];
    }
  }

  Future<void> remove(int chapterId) async {
    final d = _dir(chapterId);
    if (await d.exists()) await d.delete(recursive: true);
  }

  Future<int> bytesUsed([int? chapterId]) async {
    final d = chapterId == null ? root : _dir(chapterId);
    if (!await d.exists()) return 0;
    var n = 0;
    await for (final e in d.list(recursive: true)) {
      if (e is File) n += await e.length();
    }
    return n;
  }

  /// Chapters downloaded (done).
  Future<List<int>> downloaded() async {
    if (!await root.exists()) return const [];
    final out = <int>[];
    await for (final e in root.list()) {
      final id = int.tryParse(e.uri.pathSegments.where((s) => s.isNotEmpty).last);
      if (e is Directory && id != null && await isDownloaded(id)) out.add(id);
    }
    return out;
  }
}

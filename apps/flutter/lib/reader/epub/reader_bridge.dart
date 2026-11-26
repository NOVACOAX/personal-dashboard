import 'dart:convert';
import 'dart:ui';

/// A message from reader.js (assets/reader/reader.js), through the WebView's `HearthBridge` channel.
sealed class ReaderMessage {
  const ReaderMessage();

  static ReaderMessage? parse(String raw) {
    final Object? j;
    try {
      j = jsonDecode(raw);
    } on FormatException {
      return null;
    }
    if (j is! Map<String, dynamic>) return null;
    int i(Object? v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
    double d(Object? v) => v is num ? v.toDouble() : 0;
    return switch (j['type']) {
      'ready' => const ReadyMessage(),
      'position' => PositionMessage(page: i(j['page']), xpath: j['xpath'] as String?, progress: d(j['progress'])),
      'activity' => const ActivityMessage(),
      'selection' when j['clear'] == true => const SelectionClearedMessage(),
      'selection' => SelectionMessage(
          page: i(j['page']), xPath: j['xPath'] as String? ?? '', endingXPath: j['endingXPath'] as String? ?? '', text: j['text'] as String? ?? '',
          rect: _rect(j['rect'], d),
        ),
      'tapHighlight' => TapHighlightMessage('${j['id']}'),
      'edge' => EdgeMessage(next: j['dir'] == 'next', page: i(j['page'])),
      'tap' => TapMessage(j['zone'] as String? ?? 'middle'),
      'link' => LinkMessage(page: i(j['page']), part: j['part'] as String?),
      _ => null,
    };
  }
}

Rect _rect(Object? v, double Function(Object?) d) {
  final r = v is Map ? v : const {};
  return Rect.fromLTWH(d(r['x']), d(r['y']), d(r['w']), d(r['h']));
}

class ReadyMessage extends ReaderMessage {
  const ReadyMessage();
}

/// The first element on screen: Kavita's page and the XPath to send as `bookScrollId`; progress within the page.
class PositionMessage extends ReaderMessage {
  const PositionMessage({required this.page, required this.xpath, required this.progress});
  final int page;
  final String? xpath;
  final double progress;
}

/// A scroll or a touch (at most every 30 s): The user is reading.
class ActivityMessage extends ReaderMessage {
  const ActivityMessage();
}

class SelectionMessage extends ReaderMessage {
  const SelectionMessage({required this.page, required this.xPath, required this.endingXPath, required this.text, required this.rect});
  final int page;
  final String xPath, endingXPath, text;

  /// Where the selection is, in the WebView's pixels.
  final Rect rect;
}

class SelectionClearedMessage extends ReaderMessage {
  const SelectionClearedMessage();
}

class TapHighlightMessage extends ReaderMessage {
  const TapHighlightMessage(this.id);
  final String id;
}

/// The reader reached the end ([next]) or the start of the pages it holds; [page] is the last (first) one.
class EdgeMessage extends ReaderMessage {
  const EdgeMessage({required this.next, required this.page});
  final bool next;
  final int page;
}

class TapMessage extends ReaderMessage {
  const TapMessage(this.zone);
  final String zone;
}

/// A link inside the book to another of its pages.
class LinkMessage extends ReaderMessage {
  const LinkMessage({required this.page, this.part});
  final int page;
  final String? part;
}

/// Dart → reader.js: each command is a call of `Hearth.*` with JSON arguments.
class ReaderBridge {
  ReaderBridge(this._run);
  final Future<void> Function(String js) _run;

  Future<void> _call(String fn, List<Object?> args) => _run('Hearth.$fn(${args.map(jsonEncode).join(',')})');

  Future<void> open(List<({int page, String html})> pages, Map<String, Object> settings, {required int page, String? xpath, bool toEnd = false}) =>
      _call('open', [
        [for (final p in pages) {'page': p.page, 'html': p.html}],
        settings,
        {'page': page, 'xpath': ?xpath, if (toEnd) 'toEnd': true},
      ]);
  Future<void> append(int page, String html) => _call('append', [page, html]);
  Future<void> prepend(int page, String html) => _call('prepend', [page, html]);
  Future<void> noMore(String dir) => _call('noMore', [dir]);
  Future<void> settings(Map<String, Object> s) => _call('settings', [s]);
  Future<void> scrollToXPath(int page, String xpath) => _call('scrollToXPath', [page, xpath]);
  Future<void> colors(Map<String, String> byId) => _call('colors', [byId]);
  Future<void> draw(int page, List<Map<String, Object?>> highlights) => _call('draw', [page, highlights]);
  Future<void> clearSelection() => _call('clearSelection', []);
  Future<void> removeHighlight(String id) => _call('remove', [id]);
  Future<void> renameHighlight(String from, String to) => _call('rename', [from, to]);
  Future<void> next() => _call('next', []);
  Future<void> prev() => _call('prev', []);
}

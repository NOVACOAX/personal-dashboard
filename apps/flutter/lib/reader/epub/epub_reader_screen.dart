import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/deps.dart';
import '../../core/api.dart';
import '../highlight_bar.dart';
import '../highlights.dart';
import '../highlights_sheet.dart';
import '../keep_awake.dart';
import '../models.dart';
import '../reader_settings.dart';
import '../settings_sheet.dart';
import '../toc_sheet.dart';
import 'page_loader.dart';
import 'reader_bridge.dart';
import 'reader_surface.dart';

/// An EPUB from Kavita, read in a WebView that shows Kavita's own page HTML (mockups (b)–(d), (i)). Scrolling by
/// default: the pages follow each other with no break. The bars hide while reading; a tap in the middle shows them.
class EpubReaderScreen extends StatefulWidget {
  const EpubReaderScreen({super.key, required this.deps, required this.book, this.surface, this.onPosition});
  final AppDeps deps;
  final LibraryBook book;

  /// The WebView (tests pass a fake).
  final ReaderSurface? surface;

  /// Every place the user reaches, as Kavita's progress.
  final void Function(ReaderPosition)? onPosition;

  @override
  State<EpubReaderScreen> createState() => EpubReaderScreenState();
}

class EpubReaderScreenState extends State<EpubReaderScreen> with WidgetsBindingObserver {
  late final ReaderSurface surface;
  late final ReaderBridge bridge;
  late PageLoader loader;
  StreamSubscription<String>? _messages;
  final _ready = Completer<void>();

  /// Reading time: Kavita's progress live, and Hearth's own log (Task 7).
  late final tracker = widget.deps.reader.tracker(widget.book);
  Timer? _tick;

  ReaderSettings settings = const ReaderSettings();
  late int chapterId = widget.book.chapterIds.first;
  ChapterInfo? info;
  List<TocItem> toc = const [];

  /// Where the user is: Kavita's page, the first element on screen, and how far down that page.
  int page = 0;
  String? xpath;
  double inPage = 0;

  var _bars = false;
  var _loading = true;
  String? _error;

  /// The user went back on purpose in this session (contents, the progress bar, a highlight): Kavita may go lower.
  var wentBack = false;
  final firstWords = <int, String>{};

  /// This chapter's highlights (Kavita's and those waiting), the selection or highlight the bar is over.
  List<Annotation> highlights = const [];
  SelectionMessage? _selection;
  Annotation? _tapped;

  /// Highlights drawn by Hearth (made here, so not yet in Kavita's pages): drawn again when their page loads.
  final _drawn = <String>{};

  int get pages => info?.pages ?? widget.book.pages ?? 1;

  @override
  void initState() {
    super.initState();
    surface = widget.surface ?? WebViewSurface(background: themeColors(ReaderTheme.light).bg);
    bridge = ReaderBridge(surface.run);
    loader = PageLoader(widget.deps.reader.kavita);
    _messages = surface.messages.listen(_onMessage);
    unawaited(KeepAwake.set(true));
    WidgetsBinding.instance.addObserver(this);
    _tick = Timer.periodic(const Duration(seconds: 30), (_) => tracker.tick());
    unawaited(_start());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // In the background the session ends; the next scroll or page starts a new one.
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) tracker.paused();
  }

  @override
  void dispose() {
    tracker.closed();
    widget.deps.reader.onBehind = null;
    _tick?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    unawaited(KeepAwake.set(false));
    unawaited(_messages?.cancel());
    if (widget.surface == null) surface.dispose();
    super.dispose();
  }

  Brightness get _system => MediaQuery.platformBrightnessOf(context);
  Map<String, Object> _js() => settings.toJs(_system, width: MediaQuery.sizeOf(context).width);
  ({Color bg, Color fg, Color fg2, Color bar, Color line}) get colors => themeColors(settings.pageTheme(_system));

  Future<void> _start() async {
    final r = widget.deps.reader;
    final kavita = r.kavita;
    settings = await ReaderSettings.load(widget.deps.kv);
    if (!mounted) return;
    unawaited(surface.setBackground(colors.bg));
    final store = await r.store();
    try {
      info = await kavita.chapterInfo(chapterId);
    } on Object {
      final b = widget.book;
      info = await store?.info(chapterId) ??
          ChapterInfo(pages: b.pages ?? 1, format: b.format, seriesId: b.kavitaSeriesId ?? 0, volumeId: b.kavitaVolumeId ?? 0, libraryId: b.libraryId ?? 0, title: b.title);
    }
    try {
      toc = await kavita.chapters(chapterId);
    } on Object {
      toc = await store?.toc(chapterId) ?? const [];
    }
    highlights = await r.highlights.forChapter(chapterId);
    // Downloaded pages first; the pages read are kept, with the next three.
    loader = PageLoader(kavita, store: store, pages: pages);
    // Places that waited go first, so Kavita's answer below is the newest.
    await r.flushQueue();
    ReaderPosition? at;
    try {
      at = await kavita.getProgress(chapterId);
    } on Object {
      // Offline: where this device left it.
      at = await r.place(chapterId);
    }
    if (at != null) {
      page = at.page.clamp(0, pages - 1);
      xpath = at.page >= pages ? null : at.bookScrollId;
    }
    r.opened(chapterId);
    // Read on elsewhere while this stayed open: go there rather than send Kavita back.
    r.onBehind = (there) {
      if (mounted && there.chapterId == chapterId) unawaited(jump(there.page, at: there.bookScrollId));
    };
    final String html;
    try {
      html = await loader.page(chapterId, page);
    } on ApiUnreachable {
      return _fail("This book isn't downloaded, and the dashboard can't be reached.");
    } on ApiException catch (e) {
      return _fail("Kavita couldn't give the page: ${e.message}");
    }
    _remember(page, html);
    await _ready.future;
    if (!mounted) return;
    await bridge.open([(page: page, html: html)], _js(), page: page, xpath: xpath);
    await _paintHighlights(page);
    setState(() => _loading = false);
  }

  static String keyOf(Annotation a) => '${a.id ?? a.localId}';

  /// Kavita's highlights take their colours; those Hearth drew (or that wait) are drawn on [onPage].
  Future<void> _paintHighlights(int onPage) async {
    await bridge.colors({for (final a in highlights) keyOf(a): HighlightsRepo.slotColor(a.selectedSlotIndex)});
    final mine = [for (final a in highlights) if (a.pageNumber == onPage && (a.id == null || _drawn.contains(keyOf(a)))) a];
    if (mine.isNotEmpty) {
      await bridge.draw(onPage, [
        for (final a in mine) {'id': keyOf(a), 'xPath': a.xPath, 'endingXPath': a.endingXPath, 'text': a.selectedText, 'color': HighlightsRepo.slotColor(a.selectedSlotIndex)},
      ]);
    }
  }

  void _fail(String message) {
    if (!mounted) return;
    setState(() {
      _loading = false;
      _error = message;
    });
  }

  /// A page's first words, for the contents when Kavita has no chapters.
  void _remember(int p, String html) {
    final text = html.replaceAll(RegExp(r'<style[\s\S]*?</style>'), ' ').replaceAll(RegExp(r'<[^>]+>'), ' ').replaceAll(RegExp(r'\s+'), ' ').trim();
    if (text.isNotEmpty) firstWords[p] = text.split(' ').take(6).join(' ');
  }

  void _onMessage(String raw) {
    final m = ReaderMessage.parse(raw);
    switch (m) {
      case ReadyMessage():
        if (!_ready.isCompleted) _ready.complete();
      case PositionMessage(:final page, :final xpath, :final progress):
        this.page = page;
        this.xpath = xpath;
        inPage = progress;
        _report();
        if (mounted) setState(() {});
      case EdgeMessage(:final next, page: final at):
        unawaited(_edge(next, at));
      case TapMessage():
        if (mounted) setState(() => _bars = !_bars);
      case LinkMessage(:final page):
        unawaited(jump(page));
      case ActivityMessage() || SelectionMessage() || SelectionClearedMessage() || TapHighlightMessage() || null:
        onOther(m);
    }
  }

  /// Messages for the parts that come later (the reading log, highlights).
  @protected
  void onOther(ReaderMessage? m) {
    switch (m) {
      case ActivityMessage():
        tracker.activity();
      case SelectionMessage():
        if (mounted) {
          setState(() {
            _selection = m;
            _tapped = null;
          });
        }
      case SelectionClearedMessage():
        if (mounted && _selection != null) setState(() => _selection = null);
      case TapHighlightMessage(:final id):
        final a = highlights.where((h) => keyOf(h) == id).firstOrNull;
        if (mounted && a != null) {
          setState(() {
            _tapped = a;
            _selection = null;
          });
        }
      default:
    }
  }

  ({int chapterId, int volumeId, int seriesId, int libraryId}) get _where =>
      (chapterId: chapterId, volumeId: info?.volumeId ?? 0, seriesId: info?.seriesId ?? 0, libraryId: info?.libraryId ?? 0);

  Future<void> _highlight(SelectionMessage sel, String color, {String? note}) async {
    setState(() => _selection = null);
    final a = await widget.deps.reader.highlights.add(where: _where, page: sel.page, xPath: sel.xPath, endingXPath: sel.endingXPath, text: sel.text, color: color, note: note);
    highlights = [...highlights, a];
    _drawn.add(keyOf(a));
    await bridge.clearSelection();
    await bridge.draw(sel.page, [{'id': keyOf(a), 'xPath': a.xPath, 'endingXPath': a.endingXPath, 'text': a.selectedText, 'color': color}]);
    if (mounted) setState(() {});
  }

  Future<void> _noteOnSelection(SelectionMessage sel) async {
    final text = await showNoteEditor(context, title: 'Note', quote: sel.text, quoteColor: highlightColor(context, 'amber'));
    if (text != null) await _highlight(sel, 'amber', note: text);
  }

  Future<void> _recolor(Annotation a, String color) async {
    final b = await widget.deps.reader.highlights.edit(a, color: color);
    highlights = [for (final h in highlights) keyOf(h) == keyOf(a) ? b : h];
    await bridge.colors({keyOf(b): color});
    if (mounted) setState(() => _tapped = null);
  }

  Future<void> _editNote(Annotation a) async {
    final text = await showNoteEditor(context, title: 'Note', initial: a.note, quote: a.selectedText, quoteColor: highlightColor(context, HighlightsRepo.slotColor(a.selectedSlotIndex)));
    if (text == null) return;
    final b = await widget.deps.reader.highlights.edit(a, note: text);
    highlights = [for (final h in highlights) keyOf(h) == keyOf(a) ? b : h];
    if (mounted) setState(() => _tapped = null);
  }

  Future<void> _delete(Annotation a) async {
    setState(() => _tapped = null);
    await widget.deps.reader.highlights.remove(a);
    highlights = [for (final h in highlights) if (keyOf(h) != keyOf(a)) h];
    await bridge.removeHighlight(keyOf(a));
  }

  Future<void> _openHighlights() async {
    final r = widget.deps.reader;
    final picked = await showHighlightsSheet(context, highlights: highlights, onBookNote: (text) async {
      await r.highlights.bookNote(widget.book.bookId, text);
      unawaited(widget.deps.habits.sync().catchError((Object _) {}));
    });
    if (picked == null) return;
    if (picked.hold) return _editNote(picked.annotation);
    await jump(picked.annotation.pageNumber, at: picked.annotation.xPath);
  }

  void _report({bool back = false}) {
    final i = info;
    if (i == null) return;
    if (back) wentBack = true;
    final p = ReaderPosition(
      seriesId: i.seriesId, volumeId: i.volumeId, chapterId: chapterId, libraryId: i.libraryId, page: page, bookScrollId: xpath,
      at: widget.deps.now(), deliberateBack: wentBack,
    );
    tracker.position(p);
    unawaited(widget.deps.reader.rememberPlace(p));
    widget.onPosition?.call(p);
  }

  Future<void> _edge(bool next, int at) async {
    final target = next ? at + 1 : at - 1;
    if (target < 0 || target >= pages) return bridge.noMore(next ? 'next' : 'prev');
    final String html;
    try {
      html = await loader.page(chapterId, target);
    } on Object {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text("The next page can't be loaded right now")));
      return bridge.noMore(next ? 'next' : 'prev');
    }
    _remember(target, html);
    if (settings.mode == ReaderMode.paged) {
      await bridge.open([(page: target, html: html)], _js(), page: target, toEnd: !next);
      page = target;
      xpath = null;
      _report();
    } else if (next) {
      await bridge.append(target, html);
    } else {
      await bridge.prepend(target, html);
    }
    await _paintHighlights(target);
  }

  /// To [to] (from the contents, the progress bar, a link or a highlight); going back is on purpose.
  Future<void> jump(int to, {String? at}) async {
    final target = to.clamp(0, pages - 1);
    final back = target < page;
    final String html;
    try {
      html = await loader.page(chapterId, target);
    } on Object {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text("That page can't be loaded right now")));
      return;
    }
    _remember(target, html);
    await bridge.open([(page: target, html: html)], _js(), page: target, xpath: at);
    await _paintHighlights(target);
    page = target;
    xpath = at;
    inPage = 0;
    _report(back: back);
    if (mounted) setState(() {});
  }

  Future<void> _openToc() async {
    final to = await showTocSheet(context, toc: toc, pages: pages, current: page, firstWords: firstWords);
    if (to != null) await jump(to);
  }

  Future<void> _openSettings() => showReaderSettings(context, settings: settings, onChanged: (s) {
        setState(() => settings = s);
        unawaited(s.save(widget.deps.kv));
        unawaited(bridge.settings(_js()));
        unawaited(surface.setBackground(colors.bg));
      });

  /// Minutes left in the chapter, by Kavita's estimate for the book.
  int? get minutesLeft {
    final h = widget.book.hoursToRead;
    if (h == null || pages == 0) return null;
    return (h * 60 * (pages - page - inPage) / pages).round().clamp(0, 100000);
  }

  double get fraction => pages == 0 ? 0 : ((page + inPage) / pages).clamp(0, 1).toDouble();

  /// Extra buttons for the top bar (highlights come with Task 9).
  @protected
  List<Widget> extraActions(Color fg) => [
        IconButton(tooltip: 'Highlights', color: fg, icon: const Icon(Icons.bookmarks_outlined), onPressed: () => unawaited(_openHighlights())),
      ];

  @override
  Widget build(BuildContext context) {
    final c = colors;
    final left = minutesLeft;
    final title = info?.title ?? widget.book.title;
    return Scaffold(
      backgroundColor: c.bg,
      body: SafeArea(
        child: Stack(children: [
          Positioned.fill(child: surface.build(context)),
          if (_loading) Positioned.fill(child: ColoredBox(color: c.bg, child: Center(child: CircularProgressIndicator(color: c.fg2)))),
          if (_error != null)
            Positioned.fill(
              child: ColoredBox(
                color: c.bg,
                child: Center(child: Padding(padding: const EdgeInsets.all(32), child: Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: c.fg)))),
              ),
            ),
          if (_selection != null || _tapped != null)
            Positioned(
              left: 8, right: 8,
              top: ((_selection?.rect.top ?? 80) - 64).clamp(8, MediaQuery.sizeOf(context).height - 160).toDouble(),
              child: Center(
                child: _selection != null
                    ? HighlightBar(
                        onColor: (c) => unawaited(_highlight(_selection!, c)),
                        onNote: () => unawaited(_noteOnSelection(_selection!)),
                        onCopy: () {
                          unawaited(Clipboard.setData(ClipboardData(text: _selection!.text)));
                          setState(() => _selection = null);
                          unawaited(bridge.clearSelection());
                        },
                      )
                    : HighlightBar(
                        current: HighlightsRepo.slotColor(_tapped!.selectedSlotIndex),
                        onColor: (c) => unawaited(_recolor(_tapped!, c)),
                        onNote: () => unawaited(_editNote(_tapped!)),
                        onDelete: () => unawaited(_delete(_tapped!)),
                      ),
              ),
            ),
          if (_bars || _error != null)
            Positioned(
              left: 0, right: 0, top: 0,
              child: Material(
                color: c.bar,
                child: SizedBox(
                  height: 56,
                  child: Row(children: [
                    IconButton(tooltip: 'Back', color: c.fg, icon: const Icon(Icons.arrow_back), onPressed: () => Navigator.of(context).maybePop()),
                    Expanded(
                      child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.fg, fontSize: 15, fontWeight: FontWeight.w500)),
                        Text(widget.book.seriesTitle != null ? '${widget.book.seriesTitle} ${widget.book.seriesIndex ?? ''}'.trim() : 'Page ${page + 1} of $pages',
                            maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.fg2, fontSize: 12)),
                      ]),
                    ),
                    IconButton(tooltip: 'Contents', color: c.fg, icon: const Icon(Icons.toc), onPressed: _error != null ? null : () => unawaited(_openToc())),
                    ...extraActions(c.fg),
                    IconButton(tooltip: 'Settings', color: c.fg, icon: const Icon(Icons.text_fields), onPressed: () => unawaited(_openSettings())),
                  ]),
                ),
              ),
            ),
          if (_bars && _error == null)
            Positioned(
              left: 0, right: 0, bottom: 0,
              child: Material(
                color: c.bar,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Slider(
                      value: page.toDouble().clamp(0, (pages - 1).toDouble()),
                      max: (pages - 1).clamp(1, 100000).toDouble(),
                      divisions: (pages - 1).clamp(1, 100000),
                      activeColor: c.fg2,
                      inactiveColor: c.line,
                      label: 'Page ${page + 1}',
                      onChanged: (_) {},
                      onChangeEnd: (v) => unawaited(jump(v.round())),
                    ),
                    Row(children: [
                      Text('Page ${page + 1} of $pages · ${(fraction * 100).round()}%', style: TextStyle(color: c.fg2, fontSize: 12)),
                      const Spacer(),
                      if (left != null) Text('$left min left in chapter', style: TextStyle(color: c.fg2, fontSize: 12)),
                    ]),
                  ]),
                ),
              ),
            ),
          if (!_bars && !_loading && _error == null)
            Positioned(
              left: 24, right: 24, bottom: 4,
              child: IgnorePointer(
                child: Row(children: [
                  Expanded(child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.fg2, fontSize: 11))),
                  Text([if (left != null) '$left min left', '${(fraction * 100).round()}%'].join(' · '), style: TextStyle(color: c.fg2, fontSize: 11)),
                ]),
              ),
            ),
        ]),
      ),
    );
  }
}

import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:pdfrx/pdfrx.dart';

import '../../app/deps.dart';
import '../keep_awake.dart';
import '../models.dart';
import '../reader_settings.dart';
import '../settings_sheet.dart';

/// What the PDF view is given.
class PdfView {
  const PdfView({required this.data, required this.name, required this.initialPage, required this.paged, required this.dark, required this.background, required this.onPage, required this.onActivity, required this.onTap});
  final Uint8List data;
  final String name;

  /// 1-based, as Kavita keeps a PDF's page.
  final int initialPage;
  final bool paged, dark;
  final Color background;
  final void Function(int page) onPage;
  final VoidCallback onActivity;

  /// A single tap on the page (shows or hides the bars). pdfrx's viewer wins every tap over a GestureDetector around
  /// it, so the surface reports taps itself.
  final VoidCallback onTap;
}

/// Draws the PDF (pdfrx; tests use a fake).
abstract class PdfSurface {
  Widget build(BuildContext context, PdfView v);
  void goTo(int page);
}

class PdfrxSurface implements PdfSurface {
  final _controller = PdfViewerController();
  PageController? _pages;

  @override
  void goTo(int page) {
    if (_pages != null) {
      _pages!.jumpToPage(page - 1);
    } else if (_controller.isReady) {
      unawaited(_controller.goToPage(pageNumber: page));
    }
  }

  @override
  Widget build(BuildContext context, PdfView v) {
    // In the dark theme the page is shown inverted (mockup (h)).
    Widget page(Widget child) => v.dark
        ? ColorFiltered(colorFilter: const ColorFilter.matrix([-0.88, 0, 0, 0, 240, 0, -0.88, 0, 0, 240, 0, 0, -0.88, 0, 240, 0, 0, 0, 1, 0]), child: child)
        : child;
    final view = v.paged
        ? PdfDocumentViewBuilder(
            documentRef: PdfDocumentRefData(v.data, sourceName: v.name),
            builder: (context, doc) {
              if (doc == null) return const Center(child: CircularProgressIndicator());
              _pages ??= PageController(initialPage: v.initialPage - 1);
              return PageView.builder(
                controller: _pages,
                itemCount: doc.pages.length,
                onPageChanged: (i) => v.onPage(i + 1),
                itemBuilder: (context, i) => GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: v.onTap,
                  child: Padding(padding: const EdgeInsets.all(8), child: PdfPageView(document: doc, pageNumber: i + 1)),
                ),
              );
            },
          )
        : PdfViewer.data(
            v.data,
            sourceName: v.name,
            controller: _controller,
            initialPageNumber: v.initialPage,
            params: PdfViewerParams(
              backgroundColor: v.background,
              onPageChanged: (n) { if (n != null) v.onPage(n); },
              // false: pdfrx still does its own handling (links, clearing a selection).
              onGeneralTap: (context, controller, d) {
                if (d.type == PdfViewerGeneralTapType.tap) v.onTap();
                return false;
              },
            ),
          );
    return Listener(onPointerDown: (_) => v.onActivity(), onPointerSignal: (_) => v.onActivity(), onPointerMove: (_) => v.onActivity(), child: page(view));
  }
}

/// A PDF from Kavita (mockup (h)): pages scroll top to bottom, or turn one at a time (Pages); pinch to zoom. Its
/// place and reading time go to Kavita and the dashboard as an EPUB's do. No highlights (Kavita keeps them for EPUB).
class PdfReaderScreen extends StatefulWidget {
  const PdfReaderScreen({super.key, required this.deps, required this.book, this.surface});
  final AppDeps deps;
  final LibraryBook book;
  final PdfSurface? surface;
  @override
  State<PdfReaderScreen> createState() => _PdfReaderScreenState();
}

class _PdfReaderScreenState extends State<PdfReaderScreen> with WidgetsBindingObserver {
  late final PdfSurface surface = widget.surface ?? PdfrxSurface();
  late final tracker = widget.deps.reader.tracker(widget.book);
  late final int chapterId = widget.book.chapterIds.first;
  Timer? _tick;
  ChapterInfo? info;
  Uint8List? data;
  int page = 1;
  String? _error;
  var _bars = false;
  ReaderSettings settings = const ReaderSettings();

  int get pages => info?.pages ?? widget.book.pages ?? 1;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(KeepAwake.set(true));
    _tick = Timer.periodic(const Duration(seconds: 30), (_) => tracker.tick());
    unawaited(_start());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) tracker.paused();
  }

  @override
  void dispose() {
    tracker.closed();
    widget.deps.reader.onBehind = null;
    _tick?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    unawaited(KeepAwake.set(false));
    super.dispose();
  }

  Future<void> _start() async {
    final r = widget.deps.reader;
    settings = await ReaderSettings.load(widget.deps.kv);
    final store = await r.store();
    try {
      info = await r.kavita.chapterInfo(chapterId);
    } on Object {
      info = await store?.info(chapterId);
    }
    await r.flushQueue();
    ReaderPosition? at;
    try {
      at = await r.kavita.getProgress(chapterId);
    } on Object {
      at = await r.place(chapterId);
    }
    page = (at?.page ?? 1).clamp(1, pages);
    r.opened(chapterId);
    r.onBehind = (there) {
      if (mounted && there.chapterId == chapterId) {
        surface.goTo(there.page);
        _onPage(there.page);
      }
    };
    var bytes = await store?.pdf(chapterId);
    if (bytes == null) {
      try {
        bytes = await r.kavita.pdf(chapterId);
        unawaited(store?.savePdf(chapterId, bytes));
      } on Object {
        if (mounted) setState(() => _error = "This book isn't downloaded, and the dashboard can't be reached.");
        return;
      }
    }
    if (!mounted) return;
    setState(() => data = Uint8List.fromList(bytes!));
    _report();
  }

  void _report() {
    final b = widget.book;
    final p = ReaderPosition(
      seriesId: info?.seriesId ?? b.kavitaSeriesId ?? 0, volumeId: info?.volumeId ?? b.kavitaVolumeId ?? 0, chapterId: chapterId,
      libraryId: info?.libraryId ?? b.libraryId ?? 0, page: page, at: widget.deps.now(),
    );
    tracker.position(p);
    unawaited(widget.deps.reader.rememberPlace(p));
  }

  void _onPage(int n) {
    if (n == page) return;
    page = n;
    _report();
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final system = MediaQuery.platformBrightnessOf(context);
    final theme = settings.pageTheme(system);
    final c = themeColors(theme);
    final d = data;
    return Scaffold(
      backgroundColor: c.bg,
      body: SafeArea(
        child: Stack(children: [
          if (d != null)
            Positioned.fill(
              child: surface.build(context, PdfView(
                data: d, name: 'kavita-pdf-$chapterId', initialPage: page, paged: settings.mode == ReaderMode.paged,
                dark: theme == ReaderTheme.dark, background: c.bg, onPage: _onPage, onActivity: tracker.activity,
                onTap: () => setState(() => _bars = !_bars),
              )),
            )
          else if (_error != null)
            Center(child: Padding(padding: const EdgeInsets.all(32), child: Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: c.fg))))
          else
            Center(child: CircularProgressIndicator(color: c.fg2)),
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
                        Text(widget.book.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.fg, fontSize: 15, fontWeight: FontWeight.w500)),
                        Text('PDF · page $page of $pages', style: TextStyle(color: c.fg2, fontSize: 12)),
                      ]),
                    ),
                    IconButton(
                      tooltip: 'Settings', color: c.fg, icon: const Icon(Icons.text_fields),
                      onPressed: () => unawaited(showReaderSettings(context, settings: settings, onChanged: (s) {
                        setState(() => settings = s);
                        unawaited(s.save(widget.deps.kv));
                      })),
                    ),
                  ]),
                ),
              ),
            ),
          if (_bars && d != null)
            Positioned(
              left: 0, right: 0, bottom: 0,
              child: Material(
                color: c.bar,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Slider(
                      value: page.toDouble().clamp(1, pages.toDouble()), min: 1, max: pages.toDouble().clamp(2, 100000), activeColor: c.fg2, inactiveColor: c.line,
                      label: 'Page $page', onChanged: (_) {}, onChangeEnd: (v) => surface.goTo(v.round()),
                    ),
                    Row(children: [Text('Page $page of $pages · ${(page * 100 / pages).round()}%', style: TextStyle(color: c.fg2, fontSize: 12))]),
                  ]),
                ),
              ),
            ),
        ]),
      ),
    );
  }
}

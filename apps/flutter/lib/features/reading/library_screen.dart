import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../core/config.dart';
import '../../habits/models.dart';
import '../../reader/models.dart';
import '../../reader/open_book.dart';
import 'book_sheet.dart';
import 'timer_screen.dart';

/// The Reading tab (build 5, mockup (a)): Continue reading, then the Kavita books (the ones being read and the single
/// books in a grid, split series as rows), then the paper books with the book timer. Kept on the phone, so it shows
/// offline.
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key, required this.deps, required this.config, this.visible = true});
  final AppDeps deps;
  final Config config;
  final bool visible;
  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  List<LibraryBook> _books = const [];
  LibraryBook? _continue;
  List<ReadingBook> _paper = const [];
  StreamSubscription<List<LibraryBook>>? _sub;

  /// Books on the device (all their chapters downloaded).
  Set<int> _downloaded = const {};

  Timer? _tick;
  var _timerRuns = false;

  @override
  void initState() {
    super.initState();
    _load();
    widget.deps.reader.downloads.addListener(_onDownloads);
    // While a paper-book timer runs and this tab is open, the dashboard is asked every 30 s, so a Stop on the web
    // shows here.
    _tick = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted && widget.visible && _timerRuns) unawaited(widget.deps.habits.refresh().catchError((_) => null));
    });
  }

  @override
  void didUpdateWidget(LibraryScreen old) {
    super.didUpdateWidget(old);
    if (widget.visible && !old.visible) _load();
  }

  void _load() {
    unawaited(_sub?.cancel());
    final lib = widget.deps.reader.library;
    _sub = lib.books().listen((books) async {
      final cont = await lib.continueReading(books);
      if (mounted) {
        setState(() {
          _books = books;
          _continue = cont;
        });
      }
      await _checkDownloads();
    });
    unawaited(widget.deps.habits.readingBooks().then((p) {
      if (mounted) setState(() => _paper = p);
    }).catchError((_) {}));
  }

  @override
  void dispose() {
    _tick?.cancel();
    widget.deps.reader.downloads.removeListener(_onDownloads);
    unawaited(_sub?.cancel());
    super.dispose();
  }

  void _onDownloads() {
    if (mounted) setState(() {});
    unawaited(_checkDownloads());
  }

  Future<void> _checkDownloads() async {
    final out = <int>{};
    for (final b in _books.where((b) => b.readable)) {
      if (await widget.deps.reader.isDownloaded(b)) out.add(b.bookId);
    }
    if (mounted) setState(() => _downloaded = out);
  }

  void _sheet(LibraryBook b) => unawaited(showBookSheet(context, widget.deps, b, onOpen: () => unawaited(_open(b))));

  Future<void> _open(LibraryBook b) async {
    await widget.deps.reader.library.opened(b);
    if (!mounted) return;
    await openBook(context, widget.deps, b);
    if (mounted) _load();
  }

  Future<void> _openTimer() => Navigator.of(context).push(MaterialPageRoute(builder: (_) => TimerScreen(deps: widget.deps, config: widget.config)));

  Future<void> _start(ReadingBook b) async {
    await widget.deps.habits.pickBook(b.id, b.title, b.page, cover: b.cover);
    await widget.deps.habits.startTimer(b.id, b.title, startPage: b.page, pages: b.pages, cover: b.cover);
    if (mounted) await _openTimer();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final kavita = _books.where((b) => !b.isPaper).toList();
    final series = <String, List<LibraryBook>>{};
    for (final b in kavita.where((b) => b.seriesTitle != null && b.readable && b.status != 'reading')) {
      (series[b.seriesTitle!] ??= []).add(b);
    }
    final grid = [
      ...kavita.where((b) => b.readable && b.status == 'reading'),
      ...kavita.where((b) => b.readable && b.status != 'reading' && b.seriesTitle == null),
    ];
    final other = kavita.where((b) => !b.readable).toList();
    return Scaffold(
      body: SafeArea(
        child: StreamBuilder<HabitsToday?>(
          stream: widget.deps.habits.view(),
          builder: (context, snap) {
            final reading = snap.data?.byKey('reading');
            final timer = snap.data?.timer;
            _timerRuns = timer != null;
            return ListView(padding: const EdgeInsets.fromLTRB(16, 20, 16, 24), children: [
              Text('Reading', style: t.textTheme.headlineLarge),
              if (reading != null) Text('Today ${reading.progressText}', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
              if (_continue != null) ...[
                const SizedBox(height: 16),
                _heading(context, 'Continue reading'),
                _ContinueCard(key: const Key('continue'), book: _continue!, deps: widget.deps, onOpen: () => unawaited(_open(_continue!))),
              ],
              const SizedBox(height: 20),
              _heading(context, 'Kavita', trailing: '${kavita.length} ${kavita.length == 1 ? 'book' : 'books'}'),
              if (kavita.isEmpty)
                Text('No Kavita books yet (the dashboard brings them in every night).', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
              if (grid.isNotEmpty)
                BookGrid(books: grid, deps: widget.deps, onOpen: (b) => unawaited(_open(b)), onHold: _sheet, downloaded: _downloaded),
              if (series.isNotEmpty || other.isNotEmpty) ...[
                const SizedBox(height: 12),
                Card.filled(
                  margin: EdgeInsets.zero,
                  color: s.surfaceContainerLow,
                  clipBehavior: Clip.antiAlias,
                  child: Column(children: [
                    for (final e in series.entries)
                      ListTile(
                        leading: _RoundIcon(icon: Icons.auto_stories, color: context.dataColors.read),
                        title: Text(e.key),
                        subtitle: Text('${e.value.length} books · ${e.value.where((b) => b.status == 'finished').length} read'),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => SeriesScreen(title: e.key, books: e.value, deps: widget.deps, onOpen: _open, onHold: _sheet, downloaded: _downloaded),
                        )),
                      ),
                    for (final b in other)
                      ListTile(
                        leading: _RoundIcon(icon: Icons.collections_bookmark_outlined, color: s.onSurfaceVariant),
                        title: Text(b.title),
                        subtitle: const Text('Not readable here'),
                        trailing: Text('Read in Kavita', style: t.textTheme.labelLarge?.copyWith(color: s.primary)),
                      ),
                  ]),
                ),
              ],
              const SizedBox(height: 20),
              _heading(context, 'Paper books'),
              Card.filled(
                margin: EdgeInsets.zero,
                color: s.surfaceContainerLow,
                clipBehavior: Clip.antiAlias,
                child: Column(children: [
                  if (timer != null)
                    ListTile(
                      leading: Icon(Icons.timer, color: s.primary),
                      title: Text(timer.title),
                      subtitle: Text(timer.needsPage ? 'Stopped · waiting for the page' : 'Book timer running'),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => unawaited(_openTimer()),
                    )
                  else ...[
                    for (final b in _paper)
                      ListTile(
                        title: Text(b.title),
                        subtitle: Text([if (b.authors.isNotEmpty) b.authors.first, 'page ${b.page}'].join(' · ')),
                        trailing: FilledButton.tonalIcon(onPressed: () => unawaited(_start(b)), icon: const Icon(Icons.timer_outlined), label: const Text('Start')),
                        onTap: () => unawaited(_openTimer()),
                      ),
                    if (_paper.isEmpty)
                      ListTile(title: const Text('Book timer'), subtitle: const Text('No paper book is being read'), onTap: () => unawaited(_openTimer())),
                  ],
                ]),
              ),
            ]);
          },
        ),
      ),
    );
  }

  Widget _heading(BuildContext context, String text, {String? trailing}) {
    final t = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 8),
      child: Row(children: [
        Text(text, style: t.textTheme.titleSmall),
        const Spacer(),
        if (trailing != null) Text(trailing, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
      ]),
    );
  }
}

/// A split series' books (Goosebumps), opened from its row.
class SeriesScreen extends StatelessWidget {
  const SeriesScreen({super.key, required this.title, required this.books, required this.deps, required this.onOpen, this.onHold, this.downloaded = const {}});
  final String title;
  final List<LibraryBook> books;
  final AppDeps deps;
  final Future<void> Function(LibraryBook) onOpen;
  final void Function(LibraryBook)? onHold;
  final Set<int> downloaded;
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title)),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          BookGrid(books: books, deps: deps, onOpen: (b) => unawaited(onOpen(b)), onHold: onHold, downloaded: downloaded),
        ]),
      );
}

/// Covers in rows of three (more on a wide Mac window), with the title and how far.
class BookGrid extends StatelessWidget {
  const BookGrid({super.key, required this.books, required this.deps, required this.onOpen, this.onHold, this.downloaded = const {}});
  final List<LibraryBook> books;
  final AppDeps deps;
  final void Function(LibraryBook) onOpen;

  /// Press and hold: the book's sheet (download, remove).
  final void Function(LibraryBook)? onHold;
  final Set<int> downloaded;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return LayoutBuilder(builder: (context, box) {
      final cols = (box.maxWidth / 130).floor().clamp(3, 8);
      return GridView.count(
        crossAxisCount: cols,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 12,
        crossAxisSpacing: 10,
        childAspectRatio: .48,
        children: [
          for (final b in books)
            InkWell(
              onTap: () => onOpen(b),
              onLongPress: onHold == null ? null : () => onHold!(b),
              borderRadius: BorderRadius.circular(6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                AspectRatio(aspectRatio: 2 / 3, child: BookCover(path: b.cover, deps: deps, progress: b.fraction, badge: _badge(b))),
                const SizedBox(height: 4),
                Text(b.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.textTheme.bodySmall),
                Text(
                  [if (b.format == 'pdf') 'PDF', if (b.fraction > 0) '${(b.fraction * 100).round()}%'].join(' · '),
                  style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.onSurfaceVariant),
                ),
              ]),
            ),
        ],
      );
    });
  }
}

extension on BookGrid {
  /// Not downloaded (a cloud), downloading (a ring), downloaded (a tick).
  Widget _badge(LibraryBook b) {
    final going = deps.reader.downloads.value[b.bookId];
    final icon = going != null ? null : downloaded.contains(b.bookId) ? Icons.check : Icons.cloud_download_outlined;
    return Tooltip(
      message: going != null ? 'Downloading' : downloaded.contains(b.bookId) ? 'Downloaded' : 'Not downloaded',
      child: Container(
        width: 24, height: 24,
        decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle),
        alignment: Alignment.center,
        child: icon != null ? Icon(icon, size: 15, color: Colors.white) : SizedBox(width: 16, height: 16, child: CircularProgressIndicator(value: going, strokeWidth: 2.4, color: Colors.white)),
      ),
    );
  }
}

class _ContinueCard extends StatelessWidget {
  const _ContinueCard({super.key, required this.book, required this.deps, required this.onOpen});
  final LibraryBook book;
  final AppDeps deps;
  final VoidCallback onOpen;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final left = book.minutesLeft;
    return Card.filled(
      margin: EdgeInsets.zero,
      color: s.surfaceContainerLow,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 84, height: 124, child: BookCover(path: book.cover, deps: deps)),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(book.title, style: t.textTheme.titleMedium),
                Text(
                  [if (book.seriesTitle != null) '${book.seriesTitle} ${book.seriesIndex ?? ''}'.trim(), if (book.authors.isNotEmpty) book.authors.first].join(' · '),
                  style: t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant),
                ),
                const SizedBox(height: 8),
                LinearProgressIndicator(value: book.fraction, borderRadius: BorderRadius.circular(2)),
                const SizedBox(height: 4),
                Text(
                  ['${(book.fraction * 100).round()}%', if (left != null && left > 0) '$left min left'].join(' · '),
                  style: t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant),
                ),
                const SizedBox(height: 8),
                FilledButton.icon(onPressed: onOpen, icon: const Icon(Icons.menu_book), label: const Text('Continue')),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

class _RoundIcon extends StatelessWidget {
  const _RoundIcon({required this.icon, required this.color});
  final IconData icon;
  final Color color;
  @override
  Widget build(BuildContext context) => CircleAvatar(
        backgroundColor: color.withValues(alpha: .16),
        foregroundColor: color,
        child: Icon(icon, size: 22),
      );
}

/// A book's cover (kept on the device for offline), or a plain tile until there is one; a thin bar shows how far.
class BookCover extends StatelessWidget {
  const BookCover({super.key, required this.path, required this.deps, this.progress = 0, this.badge});
  final String? path;
  final AppDeps deps;
  final double progress;

  /// Drawn in the top right corner (the download state).
  final Widget? badge;
  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(6),
      child: Stack(fit: StackFit.expand, children: [
        FutureBuilder<File?>(
          future: path == null ? Future.value() : deps.reader.covers.file(path),
          builder: (context, snap) {
            final f = snap.data;
            return f == null ? _tile(context) : Image.file(f, fit: BoxFit.cover, errorBuilder: (_, _, _) => _tile(context));
          },
        ),
        if (progress > 0)
          Positioned(left: 0, right: 0, bottom: 0, child: LinearProgressIndicator(value: progress, minHeight: 3, backgroundColor: Colors.white30, color: Colors.white)),
        if (badge != null) Positioned(top: 4, right: 4, child: badge!),
      ]),
    );
  }

  Widget _tile(BuildContext context) {
    final c = context.dataColors.read;
    return DecoratedBox(
      decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [c, Color.lerp(c, Colors.black, .45)!])),
      child: const Center(child: Icon(Icons.auto_stories, color: Colors.white)),
    );
  }
}

import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../app/format.dart';
import '../../core/config.dart';
import '../../habits/models.dart';
import '../../habits/overlay.dart';
import 'page_sheet.dart';

/// "2:05:09" or "0:42:13".
String clockText(Duration d) => '${d.inHours}:${two(d.inMinutes % 60)}:${two(d.inSeconds % 60)}';

/// The Reading tab: the paper-book timer, until the reader app joins this tab (build 5). Pick a book from "Reading
/// now" and Start; it runs offline on the phone's clock. Stop asks for the page at once.
class TimerScreen extends StatefulWidget {
  const TimerScreen({super.key, required this.deps, required this.config, this.visible = true});
  final AppDeps deps;
  final Config config;

  /// On screen now: while a timer runs, the dashboard is asked every 30 s, so a Stop on the web shows here.
  final bool visible;
  @override
  State<TimerScreen> createState() => _TimerScreenState();
}

class _TimerScreenState extends State<TimerScreen> {
  List<ReadingBook> _books = const [];
  int? _picked;
  Timer? _tick;
  var _ticks = 0;
  var _hasTimer = false;

  @override
  void initState() {
    super.initState();
    unawaited(_loadBooks());
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      if (widget.visible && _hasTimer && ++_ticks % 30 == 0) unawaited(widget.deps.habits.refresh().catchError((_) => null));
      setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _loadBooks() async {
    final books = await widget.deps.habits.readingBooks();
    if (!mounted) return;
    // The widget's book: the one picked last time if it's still being read, else the first.
    final last = await widget.deps.habits.lastBook();
    final keep = books.where((b) => b.id == last?.id).firstOrNull;
    if (books.isNotEmpty && keep == null) await _pick(books.first);
    if (!mounted) return;
    setState(() {
      _books = books;
      _picked = keep?.id ?? _picked;
    });
  }

  /// Picking a book makes it the widgets' book at once, before a timer runs.
  Future<void> _pick(ReadingBook b) async {
    setState(() => _picked = b.id);
    await widget.deps.habits.pickBook(b.id, b.title, b.page, cover: b.cover);
  }

  Future<void> _stop(TimerState t) async {
    await widget.deps.habits.stopTimer();
    final now = (await widget.deps.habits.current())?.timer;
    if (mounted && now != null) await showPageSheet(context, widget.deps, now);
  }

  Future<void> _resume(TimerState t) async {
    final paused = widget.deps.now().toUtc().difference(t.pausedAt!);
    if (paused > pauseEndsSession) {
      await showPageSheet(context, widget.deps, t, forResume: true);
    } else {
      await widget.deps.habits.resumeTimer();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    return Scaffold(
      // Opened from the library: a way back (the Mac and the iPhone have no back key).
      appBar: Navigator.of(context).canPop() ? AppBar(toolbarHeight: 48) : null,
      body: SafeArea(
        child: StreamBuilder<HabitsToday?>(
          stream: widget.deps.habits.view(),
          builder: (context, snap) {
            final v = snap.data;
            final timer = v?.timer;
            _hasTimer = timer != null;
            final reading = v?.byKey('reading');
            return ListView(padding: const EdgeInsets.fromLTRB(16, 20, 16, 24), children: [
              Text('Reading', style: t.textTheme.headlineLarge),
              const SizedBox(height: 16),
              if (timer != null) _running(context, timer) else ..._idle(context),
              if (reading != null) ...[
                const SizedBox(height: 16),
                Text('Today ${reading.progressText}. Books you read on Kavita count by themselves.', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
              ],
            ]);
          },
        ),
      ),
    );
  }

  List<Widget> _idle(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    if (_books.isEmpty) {
      return [Text('No paper book is being read. Mark one "Reading" on the dashboard\'s Books page, and it shows here.', style: t.textTheme.bodyLarge)];
    }
    final picked = _picked ?? _books.first.id;
    return [
      Padding(padding: const EdgeInsets.only(left: 4, bottom: 8), child: Text('Book timer · Reading now', style: t.textTheme.titleSmall)),
      Card.filled(
        margin: EdgeInsets.zero,
        color: s.surfaceContainerLow,
        clipBehavior: Clip.antiAlias,
        child: RadioGroup<int>(
          groupValue: picked,
          onChanged: (id) => unawaited(_pick(_books.firstWhere((b) => b.id == id))),
          child: Column(children: [
            for (final b in _books)
              ListTile(
                leading: Radio<int>(value: b.id),
                title: Text(b.title),
                subtitle: Text([if (b.authors.isNotEmpty) b.authors.first, 'page ${b.page}'].join(' · ')),
                trailing: _Cover(size: 40, path: b.cover, deps: widget.deps),
                onTap: () => unawaited(_pick(b)),
              ),
          ]),
        ),
      ),
      const SizedBox(height: 16),
      FilledButton.icon(
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
        onPressed: () {
          final b = _books.firstWhere((x) => x.id == picked);
          unawaited(widget.deps.habits.startTimer(b.id, b.title, startPage: b.page, pages: b.pages, cover: b.cover));
        },
        icon: const Icon(Icons.play_arrow),
        label: const Text('Start'),
      ),
    ];
  }

  Widget _running(BuildContext context, TimerState timer) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final paused = timer.pausedAt != null;
    return Card.filled(
      margin: EdgeInsets.zero,
      color: s.surfaceContainerLow,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 28, 16, 24),
        child: Column(children: [
          _Cover(size: 56, path: timer.cover, deps: widget.deps),
          const SizedBox(height: 12),
          Text(timer.title, style: t.textTheme.titleLarge, textAlign: TextAlign.center),
          Text('Started ${clock(timer.startedAt)} at page ${timer.startPage}', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
          const SizedBox(height: 8),
          Text(clockText(timer.elapsed(widget.deps.now())), style: t.textTheme.displayLarge?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])),
          if (timer.needsPage) Text('Stopped · waiting for the page', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
          if (timer.pending)
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(Icons.cloud_upload_outlined, size: 16, color: s.onSurfaceVariant),
              const SizedBox(width: 4),
              Text('Waiting to send', style: t.textTheme.labelSmall?.copyWith(color: s.onSurfaceVariant)),
            ]),
          const SizedBox(height: 16),
          if (timer.needsPage)
            FilledButton(onPressed: () => showPageSheet(context, widget.deps, timer), child: const Text('Give the page'))
          else
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              FilledButton.tonalIcon(
                style: FilledButton.styleFrom(minimumSize: const Size(0, 56)),
                onPressed: () => paused ? unawaited(_resume(timer)) : unawaited(widget.deps.habits.pauseTimer()),
                icon: Icon(paused ? Icons.play_arrow : Icons.pause),
                label: Text(paused ? 'Resume' : 'Pause'),
              ),
              const SizedBox(width: 12),
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size(0, 56)),
                onPressed: () => unawaited(_stop(timer)),
                icon: const Icon(Icons.stop),
                label: const Text('Stop'),
              ),
            ]),
        ]),
      ),
    );
  }
}

/// The book's cover (kept on the phone for offline), or a plain book tile until there is one.
class _Cover extends StatelessWidget {
  const _Cover({required this.size, required this.path, required this.deps});
  final double size;
  final String? path;
  final AppDeps deps;
  @override
  Widget build(BuildContext context) {
    return FutureBuilder<File?>(
      future: path == null ? Future.value() : deps.habits.covers.file(path),
      builder: (context, snap) {
        final f = snap.data;
        if (f == null) return _tile(context);
        return ClipRRect(
          borderRadius: BorderRadius.circular(6),
          child: Image.file(f, width: size, height: size * 1.5, fit: BoxFit.cover, errorBuilder: (_, _, _) => _tile(context)),
        );
      },
    );
  }

  Widget _tile(BuildContext context) {
    final c = context.dataColors.read;
    return Container(
      width: size,
      height: size * 1.5,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(6),
        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [c, Color.lerp(c, Colors.black, .45)!]),
      ),
      child: Icon(Icons.auto_stories, color: Colors.white, size: size * .5),
    );
  }
}

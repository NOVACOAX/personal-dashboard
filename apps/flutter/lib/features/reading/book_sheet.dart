import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../reader/models.dart';

String megabytes(int bytes) => bytes < 1024 * 1024 ? '${(bytes / 1024).ceil()} KB' : '${(bytes / 1024 / 1024).toStringAsFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB';

/// A Kavita book's sheet (press and hold, mockup (g)): open it, and download it to read with no network, or remove
/// the download.
Future<void> showBookSheet(BuildContext context, AppDeps deps, LibraryBook book, {required VoidCallback onOpen}) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (context) => _BookSheet(deps: deps, book: book, onOpen: onOpen),
  );
}

class _BookSheet extends StatefulWidget {
  const _BookSheet({required this.deps, required this.book, required this.onOpen});
  final AppDeps deps;
  final LibraryBook book;
  final VoidCallback onOpen;
  @override
  State<_BookSheet> createState() => _BookSheetState();
}

class _BookSheetState extends State<_BookSheet> {
  bool? _downloaded;
  int _bytes = 0;
  String? _error;

  @override
  void initState() {
    super.initState();
    widget.deps.reader.downloads.addListener(_refresh);
    _refresh();
  }

  @override
  void dispose() {
    widget.deps.reader.downloads.removeListener(_refresh);
    super.dispose();
  }

  void _refresh() {
    final r = widget.deps.reader;
    unawaited(() async {
      final d = await r.isDownloaded(widget.book);
      final b = d ? await r.bytesOf(widget.book) : 0;
      if (!mounted) return;
      setState(() {
        _downloaded = d;
        _bytes = b;
      });
    }());
  }

  Future<void> _download() async {
    setState(() => _error = null);
    try {
      await widget.deps.reader.download(widget.book);
    } on Object {
      if (mounted) setState(() => _error = 'Stopped: no network. It carries on from here next time.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final b = widget.book;
    final progress = widget.deps.reader.downloads.value[b.bookId];
    final page = b.progressPage;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(b.title, style: t.textTheme.titleMedium),
          Text([if (b.seriesTitle != null) '${b.seriesTitle} ${b.seriesIndex ?? ''}'.trim(), b.format.toUpperCase(), if (b.pages != null) '${b.pages} pages', '${(b.fraction * 100).round()}%'].join(' · '),
              style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
          const SizedBox(height: 8),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const CircleAvatar(child: Icon(Icons.menu_book)),
            title: Text(page != null && page > 0 ? 'Continue' : 'Read'),
            subtitle: page != null && page > 0 ? Text('Page ${page + 1}') : null,
            onTap: () {
              Navigator.of(context).pop();
              widget.onOpen();
            },
          ),
          if (progress != null)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: SizedBox(width: 40, height: 40, child: CircularProgressIndicator(value: progress)),
              title: Text('Downloading ${(progress * 100).round()}%'),
              subtitle: const Text('Carries on later if interrupted'),
            )
          else if (_downloaded == true)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: CircleAvatar(backgroundColor: t.colorScheme.secondaryContainer, child: const Icon(Icons.download_done)),
              title: Text('Downloaded · ${megabytes(_bytes)}'),
              subtitle: const Text('Reads with no network'),
              trailing: TextButton(
                style: TextButton.styleFrom(foregroundColor: t.colorScheme.error),
                onPressed: () => unawaited(widget.deps.reader.removeDownload(b)),
                child: const Text('Remove download'),
              ),
            )
          else if (_downloaded == false)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const CircleAvatar(child: Icon(Icons.download)),
              title: const Text('Download'),
              subtitle: Text(_error ?? 'Read it with no network'),
              onTap: () => unawaited(_download()),
            ),
        ]),
      ),
    );
  }
}

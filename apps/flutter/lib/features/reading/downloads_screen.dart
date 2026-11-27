import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../reader/models.dart';
import 'book_sheet.dart';
import 'library_screen.dart';

/// Settings › Downloads (mockup (g)): the books kept on this device and the space they take.
class DownloadsScreen extends StatefulWidget {
  const DownloadsScreen({super.key, required this.deps});
  final AppDeps deps;
  @override
  State<DownloadsScreen> createState() => _DownloadsScreenState();
}

class _DownloadsScreenState extends State<DownloadsScreen> {
  List<(LibraryBook, int)>? _books;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    final r = widget.deps.reader;
    final all = await r.library.cached() ?? const <LibraryBook>[];
    final out = <(LibraryBook, int)>[];
    for (final b in all.where((b) => b.readable)) {
      if (await r.isDownloaded(b)) out.add((b, await r.bytesOf(b)));
    }
    if (mounted) setState(() => _books = out);
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final books = _books;
    final total = books?.fold<int>(0, (n, e) => n + e.$2) ?? 0;
    return Scaffold(
      appBar: AppBar(title: const Text('Downloads')),
      body: books == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.all(16), children: [
              Card.filled(
                margin: EdgeInsets.zero,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${books.length} ${books.length == 1 ? 'book' : 'books'} on this device', style: t.textTheme.bodyMedium),
                    Text(megabytes(total), style: t.textTheme.headlineMedium),
                    Text('Finished books can be removed; the book being read keeps its next few pages anyway.', style: t.textTheme.bodySmall),
                  ]),
                ),
              ),
              const SizedBox(height: 12),
              for (final (b, bytes) in books)
                ListTile(
                  leading: SizedBox(width: 36, height: 52, child: BookCover(path: b.cover, deps: widget.deps)),
                  title: Text(b.title),
                  subtitle: Text([megabytes(bytes), if (b.status == 'finished') 'finished' else if (b.status == 'reading') 'reading', if (b.format == 'pdf') 'PDF'].join(' · ')),
                  trailing: IconButton(
                    tooltip: 'Remove download',
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () async {
                      await widget.deps.reader.removeDownload(b);
                      await _load();
                    },
                  ),
                ),
            ]),
    );
  }
}

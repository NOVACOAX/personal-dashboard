import 'package:flutter/material.dart';

import '../app/deps.dart';
import 'epub/epub_reader_screen.dart';
import 'models.dart';
import 'pdf/pdf_reader_screen.dart';

/// Opens a Kavita book in the reader for its format, full screen.
Future<void> openBook(BuildContext context, AppDeps deps, LibraryBook book) async {
  if (!book.readable) return;
  await Navigator.of(context).push(MaterialPageRoute<void>(
    fullscreenDialog: true,
    builder: (_) => switch (book.format) {
      'epub' => EpubReaderScreen(deps: deps, book: book),
      _ => PdfReaderScreen(deps: deps, book: book),
    },
  ));
}

import 'package:flutter/material.dart';

import '../app/deps.dart';
import 'models.dart';

/// Opens a Kavita book in the reader for its format (EPUB or PDF).
Future<void> openBook(BuildContext context, AppDeps deps, LibraryBook book) async {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${book.title}: the reader comes with the next step of this build')));
}

import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

import '../core/api.dart';

/// Book covers on the phone: fetched once from the dashboard (`/api/images/…`, with the device token) and kept as
/// files, so the Reading tab shows them offline and the home-screen widget can read them.
class Covers {
  Covers({Future<Directory> Function()? dir, required this.api}) : _dir = dir ?? _defaultDir;
  final Future<Directory> Function() _dir;
  final Future<Api?> Function() api;

  static Future<Directory> _defaultDir() async => Directory('${(await getApplicationSupportDirectory()).path}/covers');

  final _found = <String, Future<File?>>{};

  /// The cover's file, or null when there's no cover or it can't be fetched yet. The same answer is given again for
  /// the same cover (screens rebuild every second while the timer runs); a miss is tried again next time.
  Future<File?> file(String? path) {
    if (path == null || path.isEmpty) return Future.value();
    return _found[path] ??= _file(path).then((f) {
      if (f == null) _found.remove(path);
      return f;
    });
  }

  Future<File?> _file(String path) async {
    final Directory dir;
    try {
      dir = await _dir();
    } catch (_) {
      return null; // no app storage (tests without the platform)
    }
    final f = File('${dir.path}/${base64Url.encode(utf8.encode(path)).replaceAll('=', '')}');
    if (await f.exists() && await f.length() > 0) return f;
    final a = await api();
    if (a == null) return null;
    try {
      final bytes = await a.bytes(path);
      if (bytes.isEmpty) return null;
      await dir.create(recursive: true);
      await f.writeAsBytes(bytes, flush: true);
      return f;
    } on ApiUnreachable {
      return null;
    } on ApiException {
      return null;
    }
  }
}

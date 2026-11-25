import 'dart:async';
import 'dart:io';

import '../widgets/widget_inbox.dart';

/// Hands the Mac widgets' taps to Hearth within seconds: watches the App Group's `pending-taps/` (where a widget
/// button writes one file per tap, `widgets_shared/Shared.swift`) and drains it, 500 ms after the last change so a
/// burst of taps is one drain. It also drains once at start, for taps made while Hearth wasn't running.
class InboxWatcher {
  InboxWatcher(this.group, this.drain, {this.debounce = const Duration(milliseconds: 500)});
  final Directory group;
  final Future<void> Function() drain;
  final Duration debounce;

  StreamSubscription<FileSystemEvent>? _sub;
  Timer? _timer;
  Future<void>? _running;
  var _again = false;

  Future<void> start() async {
    final dir = Directory('${group.path}/${WidgetInbox.tapsDir}');
    if (!dir.existsSync()) dir.createSync(recursive: true);
    _sub = dir.watch().listen((_) {
      _timer?.cancel();
      _timer = Timer(debounce, () => unawaited(_drain()));
    });
    await _drain();
  }

  /// One drain at a time; a change during one runs one more after it.
  Future<void> _drain() async {
    if (_running != null) {
      _again = true;
      return _running;
    }
    _running = () async {
      try {
        do {
          _again = false;
          try {
            await drain();
          } catch (_) {
            // A bad file is the inbox's business; the next change tries again.
          }
        } while (_again);
      } finally {
        _running = null;
      }
    }();
    return _running;
  }

  Future<void> stop() async {
    _timer?.cancel();
    await _sub?.cancel();
  }
}

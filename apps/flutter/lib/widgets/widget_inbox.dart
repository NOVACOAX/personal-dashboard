import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../habits/habits_repo.dart';
import 'widget_actions.dart';

/// What the iPhone widgets and the Shortcuts action queued in the App Group while Hearth wasn't running.
///
/// A widget button's App Intent runs in the widget extension, which has no Flutter: it writes the tap, with its own
/// UUID and the time it was made, as one file in the App Group (`pending-taps/<uuid>.json`, see
/// `ios/HearthWidgets/Shared.swift`) and shows it on the widget at once. The app moves each into the outbox here,
/// through the same code as an Android widget tap, then deletes the file. The outbox ignores an id it already has, so
/// a file left behind by a crash is never added twice.
class WidgetInbox {
  WidgetInbox(this.group);

  /// The App Group container (`group.app.hearth.dashboard`).
  final Directory group;

  static const tapsDir = 'pending-taps';

  /// App opened/closed events the "Log app event" action couldn't send (`ios/Runner/LogAppEventIntent.swift`): each
  /// is the request body, with its client id. They go out through the outbox, in the order they happened.
  static const appEventsDir = 'pending-app-events';

  Future<void> drain(HabitsRepo repo, WidgetSink sink) async {
    await _drainAppEvents(repo);
    await _drainTaps(repo, sink);
  }

  Future<void> _drainAppEvents(HabitsRepo repo) async {
    final dir = Directory('${group.path}/$appEventsDir');
    if (!dir.existsSync()) return;
    final events = <({Map<String, dynamic> body, DateTime at, File file})>[];
    for (final f in dir.listSync().whereType<File>().where((f) => f.path.endsWith('.json'))) {
      try {
        final j = jsonDecode(f.readAsStringSync()) as Map<String, dynamic>;
        events.add((body: j, at: DateTime.parse(j['at'] as String), file: f));
      } catch (_) {
        f.deleteSync();
      }
    }
    if (events.isEmpty) return;
    events.sort((a, b) => a.at.compareTo(b.at));
    for (final e in events) {
      await repo.outbox.enqueue('/api/ingest/app-event', e.body, id: e.body['clientId'] as String);
      e.file.deleteSync();
    }
    unawaited(repo.sync().catchError((_) {}));
  }

  Future<void> _drainTaps(HabitsRepo repo, WidgetSink sink) async {
    final dir = Directory('${group.path}/$tapsDir');
    if (!dir.existsSync()) return;
    final taps = <({String id, Uri url, DateTime at, File file})>[];
    for (final f in dir.listSync().whereType<File>().where((f) => f.path.endsWith('.json'))) {
      try {
        final j = jsonDecode(f.readAsStringSync()) as Map<String, dynamic>;
        taps.add((id: j['id'] as String, url: Uri.parse(j['url'] as String), at: DateTime.fromMillisecondsSinceEpoch((j['at'] as num).toInt()), file: f));
      } catch (_) {
        // Half-written or foreign: never retried.
        f.deleteSync();
      }
    }
    if (taps.isEmpty) return;
    taps.sort((a, b) => a.at.compareTo(b.at));
    for (final t in taps) {
      await handleWidgetAction(t.url, repo, sink, wait: Duration.zero, clientId: t.id, at: t.at);
      t.file.deleteSync();
    }
  }
}

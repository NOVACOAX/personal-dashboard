import 'dart:io';

import '../habits/habits_repo.dart';
import '../widgets/widget_actions.dart';
import '../widgets/widget_data.dart';
import 'day_extras.dart';
import 'mac_channel.dart';

/// The Mac's desktop widgets: their values go into the App Group's shared defaults through `pd/mac` (home_widget
/// has no Mac side), and the book cover is copied into the App Group, which the sandboxed widget can read.
class MacWidgetSink implements WidgetSink {
  MacWidgetSink(this.channel, {required this.group});
  final MacChannel channel;
  final Future<Directory?> Function() group;

  @override
  Future<void> write(Map<String, Object> data) async {
    final out = Map<String, Object>.of(data);
    final cover = data['timer.cover'];
    if (cover is String && cover.isNotEmpty) {
      final g = await group();
      final f = File(cover);
      if (g != null && f.existsSync()) {
        final copy = File('${g.path}/timer-cover.img');
        if (!copy.existsSync() || copy.lengthSync() != f.lengthSync()) f.copySync(copy.path);
        out['timer.cover'] = copy.path;
      } else {
        out['timer.cover'] = '';
      }
    }
    await channel.writeWidgetData(out);
  }

  @override
  Future<void> update() => channel.reloadWidgets();
}

/// Writes Hearth's view of today and the day's extras to the Mac widgets and redraws them.
Future<void> publishMacWidgets(HabitsRepo repo, MacWidgetSink sink, DayExtras? extras) async {
  final last = await repo.lastBook();
  final v = await repo.current();
  final cover = await repo.covers.file(v?.timer?.cover ?? (v?.timer == null ? last?.cover : null));
  await sink.write(macWidgetData(v, extras, repo.now(), lastBook: last == null ? null : (last.id, last.title), coverFile: cover?.path));
  await sink.update();
}

import 'dart:convert';

import 'package:drift/drift.dart' show Variable;

import '../core/api.dart';
import '../core/db.dart';
import 'kavita_api.dart';
import 'models.dart';

/// Places Kavita didn't get (offline, Kavita down), newest per chapter, sent when it can be reached: on opening a
/// book, on reconnecting and with every outbox drain (the hourly sync, the Mac's runtime).
///
/// Kavita takes any page it's sent, so a place that waited must not undo reading done since on another device:
/// when Kavita is further on, the queued place is dropped — unless the user went back on purpose (spec §4).
class ProgressQueue {
  ProgressQueue(this.db);
  final AppDb db;

  Future<void> add(ReaderPosition p) async {
    final rows = await db.customSelect('select at from pending_progress where chapter_id = ?', variables: [Variable.withInt(p.chapterId)]).get();
    if (rows.isNotEmpty && rows.first.read<int>('at') > p.at.millisecondsSinceEpoch) return;
    await db.customStatement(
      'insert into pending_progress (chapter_id, body, at) values (?, ?, ?) on conflict(chapter_id) do update set body = excluded.body, at = excluded.at',
      [p.chapterId, jsonEncode(p.toJson()), p.at.millisecondsSinceEpoch],
    );
  }

  /// A live send reached Kavita: an older place waiting for that chapter is out of date.
  Future<void> sentLive(ReaderPosition p) => db.customStatement('delete from pending_progress where chapter_id = ? and at <= ?', [p.chapterId, p.at.millisecondsSinceEpoch]);

  Future<List<ReaderPosition>> pending() async => [
        for (final r in await db.customSelect('select body from pending_progress order by at').get())
          ReaderPosition.fromJson(jsonDecode(r.read<String>('body')) as Map<String, dynamic>),
      ];

  /// Sends what waited. Stops at the first failure (kept for next time).
  Future<({int sent, int dropped})> flush(KavitaApi kavita) async {
    var sent = 0, dropped = 0;
    for (final p in await pending()) {
      try {
        final there = await kavita.getProgress(p.chapterId);
        // Kavita moved after this place was made (read further on another device): it's stale, gone back to on
        // purpose or not. Otherwise only a deliberate move back may lower Kavita's page.
        final stale = there != null && (there.at.isAfter(p.at) || (there.page > p.page && !p.deliberateBack));
        if (stale) {
          dropped++;
        } else {
          await kavita.saveProgress(p);
          sent++;
        }
      } on ApiUnreachable {
        break;
      } on ApiException catch (e) {
        // Try again later only when it may work then; a place Kavita refuses would block the rest for good.
        if (e.status >= 500 || e.status == 401 || e.status == 408 || e.status == 429) break;
        dropped++;
      }
      await db.customStatement('delete from pending_progress where chapter_id = ? and at = ?', [p.chapterId, p.at.millisecondsSinceEpoch]);
    }
    return (sent: sent, dropped: dropped);
  }
}

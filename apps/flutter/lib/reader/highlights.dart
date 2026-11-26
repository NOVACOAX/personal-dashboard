import 'dart:convert';

import 'package:uuid/uuid.dart';

import '../core/api.dart';
import '../core/kv.dart';
import '../core/outbox.dart';
import 'kavita_api.dart';
import 'models.dart';

/// Highlights and notes, kept in Kavita (so its web reader shows them; the dashboard imports them from there).
/// Every write waits in a queue on the device with Hearth's own id and goes to Kavita when it can be reached:
/// the screen shows it at once, offline too. A create is matched against Kavita's list before it's sent again, so a
/// retry after a lost answer never makes a second one.
class HighlightsRepo {
  HighlightsRepo({required this.kavita, required this.kv, required this.outbox});
  final KavitaApi kavita;
  final KeyValueStore kv;
  final Outbox outbox;

  static const _pendingKey = 'reader.hl.pending';
  static const _idsKey = 'reader.hl.ids';
  static String _cacheKey(int chapterId) => 'reader.hl.$chapterId';

  /// The dashboard's colours → Kavita's highlight slots, by nearest colour (the user's slots: 0 cyan, 1 green, 2 yellow,
  /// 3 orange, 4 magenta; docs/handoff-kavita-check.md). The inverse of the dashboard's `slotColor`.
  static int colorSlot(String color) => switch (color) { 'green' => 1, 'pink' => 4, 'blue' => 0, _ => 2 };
  static String slotColor(int slot) => switch (slot) { 0 => 'blue', 1 => 'green', 4 => 'pink', _ => 'amber' };

  Future<List<Map<String, dynamic>>> _pending() async => [for (final o in jsonDecode(await kv.get(_pendingKey) ?? '[]') as List) o as Map<String, dynamic>];
  Future<void> _savePending(List<Map<String, dynamic>> ops) => kv.set(_pendingKey, jsonEncode(ops));
  Future<Map<String, int>> _ids() async => (jsonDecode(await kv.get(_idsKey) ?? '{}') as Map).map((k, v) => MapEntry('$k', (v as num).toInt()));

  /// Kavita's highlights for a chapter (cached for offline), with the writes still waiting laid on top.
  Future<List<Annotation>> forChapter(int chapterId) async {
    List<Annotation> list;
    try {
      list = await kavita.annotations(chapterId);
      await kv.set(_cacheKey(chapterId), jsonEncode([for (final a in list) a.toJson()]));
    } on Object {
      list = [for (final a in jsonDecode(await kv.get(_cacheKey(chapterId)) ?? '[]') as List) Annotation.fromJson(a as Map<String, dynamic>)];
    }
    final ids = await _ids();
    final byKey = {for (final a in list) 'k${a.id}': a};
    for (final op in await _pending()) {
      final a = Annotation.fromJson(op['a'] as Map<String, dynamic>);
      if (a.chapterId != chapterId) continue;
      final id = a.id ?? ids[a.localId];
      final key = id != null ? 'k$id' : 'l${a.localId}';
      switch (op['op']) {
        case 'create' || 'update':
          byKey[key] = id != null ? a.copyWith(id: id) : a;
        case 'delete':
          byKey.remove(key);
      }
    }
    return byKey.values.toList()..sort((a, b) => a.pageNumber.compareTo(b.pageNumber));
  }

  Future<Annotation> add({
    required ({int chapterId, int volumeId, int seriesId, int libraryId}) where, required int page, required String xPath,
    required String endingXPath, required String text, required String color, String? note,
  }) async {
    final a = Annotation(
      localId: const Uuid().v4(), chapterId: where.chapterId, volumeId: where.volumeId, seriesId: where.seriesId, libraryId: where.libraryId,
      pageNumber: page, xPath: xPath, endingXPath: endingXPath, selectedText: text, selectedSlotIndex: colorSlot(color),
      comment: note == null || note.trim().isEmpty ? null : note.trim(),
    );
    await _savePending([...await _pending(), {'op': 'create', 'a': a.toJson()}]);
    await flush();
    final id = (await _ids())[a.localId];
    return id == null ? a : a.copyWith(id: id);
  }

  Future<Annotation> edit(Annotation a, {String? color, String? note}) async {
    final changed = a.copyWith(selectedSlotIndex: color == null ? null : colorSlot(color), comment: note, clearComment: note != null && note.trim().isEmpty);
    final ops = await _pending();
    final waiting = a.id == null ? ops.indexWhere((o) => o['op'] == 'create' && (o['a'] as Map)['localId'] == a.localId) : -1;
    if (waiting >= 0) {
      ops[waiting] = {'op': 'create', 'a': changed.toJson()};
    } else {
      ops.add({'op': 'update', 'a': changed.toJson()});
    }
    await _savePending(ops);
    await flush();
    return changed;
  }

  Future<void> remove(Annotation a) async {
    final ops = await _pending();
    final ids = await _ids();
    if (a.id == null && ids[a.localId] == null) {
      // Never reached Kavita: it just goes.
      ops.removeWhere((o) => (o['a'] as Map)['localId'] == a.localId);
    } else {
      ops.add({'op': 'delete', 'a': a.toJson()});
    }
    await _savePending(ops);
    await flush();
  }

  /// A note on the whole book, to the dashboard's book page (through the outbox, by its client id).
  Future<void> bookNote(int bookId, String text) => outbox.enqueue('/api/books/$bookId/notes', {'text': text.trim()});

  /// Sends what waits, in order; stops at the first that can't go now (kept), drops one Kavita refuses.
  Future<void> flush() async {
    final ops = await _pending();
    final ids = await _ids();
    while (ops.isNotEmpty) {
      final op = ops.first;
      final a = Annotation.fromJson(op['a'] as Map<String, dynamic>);
      try {
        switch (op['op']) {
          case 'create':
            if (ids[a.localId] == null) {
              final there = (await kavita.annotations(a.chapterId))
                  .where((k) => k.xPath == a.xPath && k.endingXPath == a.endingXPath && k.selectedText == a.selectedText)
                  .firstOrNull;
              ids[a.localId!] = (there ?? await kavita.createAnnotation(a)).id!;
              await kv.set(_idsKey, jsonEncode(ids));
            }
          case 'update':
            final id = a.id ?? ids[a.localId];
            if (id == null) throw ApiUnreachable('its create has not gone yet');
            await kavita.updateAnnotation(a.copyWith(id: id));
          case 'delete':
            final id = a.id ?? ids[a.localId];
            if (id != null) await kavita.deleteAnnotation(id);
        }
      } on ApiUnreachable {
        break;
      } on ApiException catch (e) {
        if (e.status >= 500 || e.status == 401 || e.status == 408 || e.status == 429) break;
      } on Object {
        break; // a lost answer: the next flush finds what Kavita made
      }
      ops.removeAt(0);
      await _savePending(ops);
    }
  }
}

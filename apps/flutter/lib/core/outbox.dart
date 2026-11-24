import 'dart:convert';

import 'package:drift/drift.dart' show Variable;
import 'package:uuid/uuid.dart';

import 'api.dart';
import 'db.dart';

class DrainResult {
  const DrainResult({this.sent = 0, this.failed = 0, this.offline = false});
  final int sent;
  final int failed;

  /// Stopped early (no network, the dashboard down or refusing the token); the rest goes next run.
  final bool offline;
}

class FailedItem {
  const FailedItem(this.clientId, this.path, this.error);
  final String clientId;
  final String path;
  final String? error;
}

/// A tap the dashboard's answer doesn't show yet: waiting, being sent, or sent but not yet in a refreshed answer.
class PendingItem {
  const PendingItem({required this.clientId, required this.method, required this.path, required this.body, required this.createdAt, this.sent = false});
  final String clientId;
  final String method;
  final String path;
  final Map<String, dynamic> body;
  final DateTime createdAt;

  /// The dashboard has it; it stays shown until a refresh made after it (then `purgeSent`).
  final bool sent;
}

/// Decides about an item the dashboard refused (4xx): true when the caller dealt with it (it's dropped), false to
/// keep it as failed for the status screen.
typedef OnRefused = Future<bool> Function(PendingItem item, ApiException e);

/// Taps made offline wait here and go to the dashboard exactly once (spec §7.2): each gets a client UUID at once,
/// sent as `clientId`, and the dashboard stores it, so a retry is a no-op. Items carry their HTTP method in the
/// path column ("PUT /api/…"); a plain path is a POST.
class Outbox {
  Outbox(this.db, {DateTime Function()? clock}) : _clock = clock ?? DateTime.now;
  final AppDb db;
  final DateTime Function() _clock;

  /// Statuses that mean "try again later", not "this item is bad".
  static const _retry = {401, 408, 429};

  /// An item left "sending" this long (the app was killed mid-send) is sent again; the dashboard ignores a repeat.
  static const staleSend = Duration(minutes: 2);

  /// [id]: a tap made elsewhere (the iPhone widget) brings its own; adding the same id again is a no-op.
  Future<String> enqueue(String path, Map<String, dynamic> body, {String method = 'POST', String? id}) async {
    id ??= const Uuid().v4();
    await db.customStatement(
      'insert or ignore into outbox (client_id, path, body, created_at) values (?, ?, ?, ?)',
      [id, method == 'POST' ? path : '$method $path', jsonEncode({...body, 'clientId': id}), _clock().millisecondsSinceEpoch],
    );
    return id;
  }

  Future<int> pending() async =>
      (await db.customSelect("select count(*) as n from outbox where status in ('pending', 'sending')").getSingle()).read<int>('n');

  /// Everything the cached answer may not show yet, oldest first: waiting, being sent, and sent since the last refresh.
  Future<List<PendingItem>> pendingItems() async => [
        for (final r in await db.customSelect("select client_id, path, body, created_at, status from outbox where status in ('pending', 'sending', 'sent') order by created_at, rowid").get())
          _item(r.read<String>('client_id'), r.read<String>('path'), r.read<String>('body'), r.read<int>('created_at'), sent: r.read<String>('status') == 'sent'),
      ];

  /// A refresh started at [before] shows every item sent by then: they needn't be laid on top any more.
  Future<void> purgeSent(DateTime before) =>
      db.customStatement("delete from outbox where status = 'sent' and coalesce(sending_at, 0) <= ?", [before.millisecondsSinceEpoch]);

  /// Takes back an item that is still waiting. False once it is being sent or was sent: undo it on the dashboard then.
  Future<bool> cancel(String clientId) async =>
      await db.customUpdate("delete from outbox where client_id = ? and status = 'pending'", variables: [Variable.withString(clientId)], updates: {}) > 0;

  Future<List<FailedItem>> failedItems() async => [
        for (final r in await db.customSelect("select client_id, path, error from outbox where status = 'failed' order by created_at").get())
          FailedItem(r.read<String>('client_id'), _split(r.read<String>('path')).$2, r.readNullable<String>('error')),
      ];

  static (String, String) _split(String stored) {
    final i = stored.indexOf(' ');
    return i > 0 ? (stored.substring(0, i), stored.substring(i + 1)) : ('POST', stored);
  }

  static PendingItem _item(String id, String path, String body, int createdAt, {bool sent = false}) {
    final (method, p) = _split(path);
    return PendingItem(clientId: id, method: method, path: p, body: jsonDecode(body) as Map<String, dynamic>, createdAt: DateTime.fromMillisecondsSinceEpoch(createdAt), sent: sent);
  }

  Future<DrainResult> drain(Api api, {OnRefused? onRefused}) async {
    final stale = _clock().subtract(staleSend).millisecondsSinceEpoch;
    final rows = await db.customSelect(
      "select client_id, path, body, created_at, status, sending_at from outbox where status in ('pending', 'sending') order by created_at, rowid",
    ).get();
    var sent = 0, failed = 0;
    for (final r in rows) {
      // First in, first out: while another drain is sending an earlier item, the later ones wait (an Undo must
      // never reach the dashboard before its glass).
      if (r.read<String>('status') == 'sending' && (r.readNullable<int>('sending_at') ?? 0) >= stale) break;
      final item = _item(r.read<String>('client_id'), r.read<String>('path'), r.read<String>('body'), r.read<int>('created_at'));
      final id = item.clientId;
      // Claim it, so an Undo now can't take it back while it's on its way (and another drain skips it).
      final claimed = await db.customUpdate(
        "update outbox set status = 'sending', sending_at = ? where client_id = ? and (status = 'pending' or (status = 'sending' and coalesce(sending_at, 0) < ?))",
        variables: [Variable.withInt(_clock().millisecondsSinceEpoch), Variable.withString(id), Variable.withInt(stale)],
        updates: {},
      );
      if (claimed == 0) break;
      try {
        await api.send(item.method, item.path, item.body);
      } on ApiUnreachable {
        await _release(id);
        return DrainResult(sent: sent, failed: failed, offline: true);
      } on ApiException catch (e) {
        if (_retry.contains(e.status) || e.status >= 500) {
          await _release(id);
          return DrainResult(sent: sent, failed: failed, offline: true);
        }
        if (onRefused != null && await onRefused(item, e)) {
          await db.customStatement('delete from outbox where client_id = ?', [id]);
          continue;
        }
        await db.customStatement("update outbox set status = 'failed', error = ? where client_id = ?", [e.message, id]);
        failed++;
        continue;
      }
      // Kept (as sent) until a refresh shows it, so the count never drops back meanwhile.
      await db.customStatement("update outbox set status = 'sent', sending_at = ? where client_id = ?", [_clock().millisecondsSinceEpoch, id]);
      sent++;
    }
    return DrainResult(sent: sent, failed: failed);
  }

  Future<void> _release(String id) => db.customStatement("update outbox set status = 'pending', sending_at = null where client_id = ? and status = 'sending'", [id]);
}

import 'dart:convert';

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

/// Taps made offline wait here and go to the dashboard exactly once (spec §7.2): each gets a client UUID at once,
/// sent as `clientId`, and the dashboard stores it as the external id, so a retry is a no-op. Build 2 posts its
/// logs through it.
class Outbox {
  Outbox(this.db);
  final AppDb db;

  /// Statuses that mean "try again later", not "this item is bad".
  static const _retry = {401, 408, 429};

  Future<String> enqueue(String path, Map<String, dynamic> body) async {
    final id = const Uuid().v4();
    await db.customStatement(
      'insert into outbox (client_id, path, body, created_at) values (?, ?, ?, ?)',
      [id, path, jsonEncode({...body, 'clientId': id}), DateTime.now().millisecondsSinceEpoch],
    );
    return id;
  }

  Future<int> pending() async =>
      (await db.customSelect("select count(*) as n from outbox where status = 'pending'").getSingle()).read<int>('n');

  Future<List<FailedItem>> failedItems() async => [
        for (final r in await db.customSelect("select client_id, path, error from outbox where status = 'failed' order by created_at").get())
          FailedItem(r.read<String>('client_id'), r.read<String>('path'), r.readNullable<String>('error')),
      ];

  Future<DrainResult> drain(Api api) async {
    final rows = await db.customSelect("select client_id, path, body from outbox where status = 'pending' order by created_at").get();
    var sent = 0, failed = 0;
    for (final r in rows) {
      final id = r.read<String>('client_id');
      try {
        await api.post(r.read<String>('path'), jsonDecode(r.read<String>('body')) as Object);
      } on ApiUnreachable {
        return DrainResult(sent: sent, failed: failed, offline: true);
      } on ApiException catch (e) {
        if (_retry.contains(e.status) || e.status >= 500) return DrainResult(sent: sent, failed: failed, offline: true);
        await db.customStatement("update outbox set status = 'failed', error = ? where client_id = ?", [e.message, id]);
        failed++;
        continue;
      }
      await db.customStatement('delete from outbox where client_id = ?', [id]);
      sent++;
    }
    return DrainResult(sent: sent, failed: failed);
  }
}


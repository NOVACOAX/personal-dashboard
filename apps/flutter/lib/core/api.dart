import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'config.dart';

/// The dashboard answered with an error status. Never retried on another address: the dashboard was reached.
class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;
  @override
  String toString() => 'ApiException($status): $message';
}

/// None of the addresses could be reached (no network, Tailscale off and away from home, server down).
class ApiUnreachable implements Exception {
  ApiUnreachable(this.cause);
  final Object cause;
  @override
  String toString() => 'ApiUnreachable: $cause';
}

/// Talks to the dashboard with the device token. Tries the addresses in order on connection errors and timeouts
/// only, then sticks to the first one that answered for the rest of its life (one sync run).
class Api {
  Api(this.config, {http.Client? client, this.timeout = const Duration(seconds: 8), this.uploadTimeout = const Duration(seconds: 60)})
      : _client = client ?? http.Client();

  final Config config;

  /// For GETs: an address that doesn't answer in this time counts as unreachable.
  final Duration timeout;

  /// For POSTs, whose bodies (a chunk of health minutes) can take a while on a slow uplink.
  final Duration uploadTimeout;

  /// True once a request found no address answering (for the sync report: offline, not merely idle).
  bool unreachable = false;
  final http.Client _client;
  Uri? _active;

  /// The address that answered, or null before any did.
  Uri? get activeBase => _active;

  /// The active address is the first one (Tailscale); false when the app fell back to the home network.
  bool get viaFirst => _active != null && _active == config.urls.first;

  Future<Map<String, dynamic>> get(String path) => _send('GET', path);
  Future<Map<String, dynamic>> post(String path, Object body) => _send('POST', path, body);

  /// The body of a GET as text (a Kavita book page, which comes as `text/plain` HTML).
  Future<String> text(String path) async => utf8.decode(await bytes(path), allowMalformed: true);

  /// The raw bytes of a GET (a book cover, a picture in a book, a PDF). [limit] is for a big file (default [timeout]).
  Future<List<int>> bytes(String path, {Duration? limit}) async {
    final wait = limit ?? timeout;
    final bases = _active != null ? [_active!] : config.urls;
    Object? lastError;
    for (final base in bases) {
      final req = http.Request('GET', base.resolve(path))..headers['authorization'] = 'Bearer ${config.token}';
      final http.Response res;
      try {
        res = await http.Response.fromStream(await _client.send(req).timeout(wait)).timeout(wait);
      } on Exception catch (e) {
        if (e is! SocketException && e is! TimeoutException && e is! http.ClientException && e is! HandshakeException) rethrow;
        lastError = e;
        continue;
      }
      _active = base;
      if (res.statusCode < 200 || res.statusCode >= 300) throw ApiException(res.statusCode, _message(res));
      return res.bodyBytes;
    }
    unreachable = true;
    throw ApiUnreachable(lastError ?? 'no address');
  }

  /// Any method; GET and DELETE go without a body.
  Future<Map<String, dynamic>> send(String method, String path, [Object? body]) =>
      _send(method, path, method == 'GET' || method == 'DELETE' ? null : body);

  Future<Map<String, dynamic>> _send(String method, String path, [Object? body]) async {
    final bases = _active != null ? [_active!] : config.urls;
    Object? lastError;
    for (final base in bases) {
      final req = http.Request(method, base.resolve(path))
        ..headers['authorization'] = 'Bearer ${config.token}'
        ..headers['accept'] = 'application/json';
      if (body != null) {
        req.headers['content-type'] = 'application/json';
        req.body = jsonEncode(body);
      }
      final http.Response res;
      final limit = body == null ? timeout : uploadTimeout;
      try {
        res = await http.Response.fromStream(await _client.send(req).timeout(limit)).timeout(limit);
      } on SocketException catch (e) {
        lastError = e;
        continue;
      } on TimeoutException catch (e) {
        lastError = e;
        continue;
      } on http.ClientException catch (e) {
        lastError = e;
        continue;
      } on HandshakeException catch (e) {
        lastError = e;
        continue;
      }
      _active = base;
      if (res.statusCode < 200 || res.statusCode >= 300) throw ApiException(res.statusCode, _message(res));
      if (res.body.isEmpty) return {};
      final decoded = jsonDecode(res.body);
      return decoded is Map<String, dynamic> ? decoded : {'data': decoded};
    }
    unreachable = true;
    throw ApiUnreachable(lastError ?? 'no address');
  }

  static String _message(http.Response res) {
    try {
      final j = jsonDecode(res.body);
      if (j is Map && j['statusMessage'] is String) return j['statusMessage'] as String;
      if (j is Map && j['message'] is String) return j['message'] as String;
    } on FormatException {
      // not JSON
    }
    return res.reasonPhrase ?? 'HTTP ${res.statusCode}';
  }

  void close() => _client.close();
}

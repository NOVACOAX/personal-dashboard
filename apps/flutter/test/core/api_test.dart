import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';

Config config() => Config(
      urls: [Uri.parse('https://a.ts.net:10000'), Uri.parse('http://192.168.1.10:8790')],
      token: 'pd_secret',
      deviceName: 'android',
      installId: 'install-1',
    );

void main() {
  test('sends the token as Bearer to the first address', () async {
    final seen = <http.Request>[];
    final api = Api(config(), client: MockClient((r) async {
      seen.add(r);
      return http.Response('{"device":{"id":1,"name":"android"}}', 200);
    }));
    expect(await api.get('/api/app/whoami'), {'device': {'id': 1, 'name': 'android'}});
    expect(seen.single.url.toString(), 'https://a.ts.net:10000/api/app/whoami');
    expect(seen.single.headers['authorization'], 'Bearer pd_secret');
    expect(api.activeBase!.host, 'a.ts.net');
  });

  test('falls back to LAN only when Tailscale cannot be reached, and sticks to it', () async {
    final hosts = <String>[];
    final api = Api(config(), client: MockClient((r) async {
      hosts.add(r.url.host);
      if (r.url.host == 'a.ts.net') throw const SocketException('Connection refused');
      return http.Response('{"ok":true}', 200);
    }));
    expect(await api.post('/api/ingest/health', {'x': 1}), {'ok': true});
    expect(api.activeBase!.host, '192.168.1.10');
    await api.get('/api/today');
    expect(hosts, ['a.ts.net', '192.168.1.10', '192.168.1.10']);
  });

  test('a timeout counts as unreachable', () async {
    final api = Api(config(), timeout: const Duration(milliseconds: 20), client: MockClient((r) async {
      if (r.url.host == 'a.ts.net') await Future<void>.delayed(const Duration(seconds: 1));
      return http.Response('{}', 200);
    }));
    await api.get('/x');
    expect(api.activeBase!.host, '192.168.1.10');
  });

  test('does not fall back on 401', () async {
    final hosts = <String>[];
    final api = Api(config(), client: MockClient((r) async {
      hosts.add(r.url.host);
      return http.Response('{"statusMessage":"Invalid token"}', 401);
    }));
    await expectLater(api.get('/api/app/whoami'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));
    expect(hosts, ['a.ts.net']);
  });

  test('does not fall back on 500 either', () async {
    final hosts = <String>[];
    final api = Api(config(), client: MockClient((r) async {
      hosts.add(r.url.host);
      return http.Response('boom', 500);
    }));
    await expectLater(api.get('/x'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 500)));
    expect(hosts, ['a.ts.net']);
  });

  test('when no address answers it throws an unreachable error', () async {
    final api = Api(config(), client: MockClient((r) async => throw const SocketException('down')));
    await expectLater(api.get('/x'), throwsA(isA<ApiUnreachable>()));
    expect(api.activeBase, isNull);
  });

  test('posts JSON', () async {
    late http.Request seen;
    final api = Api(config(), client: MockClient((r) async {
      seen = r;
      return http.Response('{}', 200);
    }));
    await api.post('/p', {'a': 1});
    expect(seen.headers['content-type'], startsWith('application/json'));
    expect(jsonDecode(seen.body), {'a': 1});
  });

  test('a slow upload is not taken for an unreachable address', () async {
    final hosts = <String>[];
    final api = Api(config(), timeout: const Duration(milliseconds: 20), uploadTimeout: const Duration(seconds: 2), client: MockClient((r) async {
      hosts.add(r.url.host);
      await Future<void>.delayed(const Duration(milliseconds: 200));
      return http.Response('{}', 200);
    }));
    await api.post('/api/ingest/health', {'big': true});
    expect(hosts, ['a.ts.net']);
  });

  test('remembers that no address answered', () async {
    final api = Api(config(), client: MockClient((r) async => throw const SocketException('down')));
    expect(api.unreachable, isFalse);
    await expectLater(api.get('/x'), throwsA(isA<ApiUnreachable>()));
    expect(api.unreachable, isTrue);
  });
}

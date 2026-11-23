import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/habits/covers.dart';

void main() {
  late Directory dir;
  setUp(() => dir = Directory.systemTemp.createTempSync('covers'));
  tearDown(() => dir.deleteSync(recursive: true));

  test('a cover is fetched with the token once, then read from disk (offline too, and by the widget)', () async {
    var calls = 0;
    final png = Uint8List.fromList([137, 80, 78, 71, 1, 2, 3]);
    Api api(bool online) => Api(
          const Config(urls: [], token: 'pd_x', deviceName: 'a', installId: 'i').withUrls([Uri.parse('https://a.ts.net')]),
          client: MockClient((r) async {
            if (!online) throw http.ClientException('offline');
            calls++;
            expect(r.headers['authorization'], 'Bearer pd_x');
            return http.Response.bytes(png, 200, headers: {'content-type': 'image/png'});
          }),
        );
    var online = true;
    final covers = Covers(dir: () async => dir, api: () async => api(online));
    final f = await covers.file('/api/images/openlibrary/123');
    expect(f!.readAsBytesSync(), png);
    online = false;
    expect((await covers.file('/api/images/openlibrary/123'))!.path, f.path);
    expect(calls, 1);
    expect(await covers.file(null), isNull);
    expect(await covers.file('/api/images/openlibrary/999'), isNull);
  });
}

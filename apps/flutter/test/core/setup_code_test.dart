import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/core/setup_code.dart';

void main() {
  test('parses the dashboard QR', () {
    final c = SetupCode.parse('{"v":1,"urls":["https://a.ts.net:10000","http://192.168.1.10:8790"],"token":"pd_x","name":"android"}');
    expect(c.urls.first.host, 'a.ts.net');
    expect(c.urls.last.port, 8790);
    expect(c.token, 'pd_x');
    expect(c.name, 'android');
  });

  test('accepts surrounding whitespace from a paste', () {
    expect(SetupCode.parse('  {"v":1,"urls":["https://a.ts.net"],"token":"pd_x","name":"a"}\n').token, 'pd_x');
  });

  test('rejects other codes', () {
    expect(() => SetupCode.parse('hello'), throwsFormatException);
    expect(() => SetupCode.parse('pd_abc'), throwsFormatException);
    expect(() => SetupCode.parse('{"v":2,"urls":["https://a"],"token":"pd_x","name":"a"}'), throwsFormatException);
    expect(() => SetupCode.parse('{"v":1,"urls":[],"token":"pd_x","name":"a"}'), throwsFormatException);
    expect(() => SetupCode.parse('{"v":1,"urls":["ftp://a"],"token":"pd_x","name":"a"}'), throwsFormatException);
    expect(() => SetupCode.parse('{"v":1,"urls":["https://a"],"token":"abc","name":"a"}'), throwsFormatException);
  });

  test('the error message is the one the screen shows', () {
    expect(() => SetupCode.parse('hello'), throwsA(isA<FormatException>().having((e) => e.message, 'message', 'Not a dashboard setup code')));
  });

  test('on the iPhone only the Tailscale (https) address is kept', () {
    final c = SetupCode.parse('{"v":1,"urls":["https://a.ts.net:10000","http://192.168.1.10:8790"],"token":"pd_x","name":"iphone"}', httpsOnly: true);
    expect(c.urls, [Uri.parse('https://a.ts.net:10000')]);
  });

  test('on the iPhone a code with no https address is refused', () {
    expect(() => SetupCode.parse('{"v":1,"urls":["http://192.168.1.10:8790"],"token":"pd_x","name":"iphone"}', httpsOnly: true), throwsFormatException);
  });

  group('a bare token', () {
    const builtIn = ['https://a.ts.net:10000', 'http://192.168.1.10:8790'];

    test('uses the addresses built into this copy of Hearth', () {
      final c = SetupCode.parse('  pd_abc\n', builtInUrls: builtIn);
      expect(c.urls, [Uri.parse('https://a.ts.net:10000'), Uri.parse('http://192.168.1.10:8790')]);
      expect(c.token, 'pd_abc');
    });

    test('on the iPhone keeps only the https one', () {
      expect(SetupCode.parse('pd_abc', builtInUrls: builtIn, httpsOnly: true).urls, [Uri.parse('https://a.ts.net:10000')]);
    });

    test('is refused when this copy has no addresses built in', () {
      expect(() => SetupCode.parse('pd_abc', builtInUrls: const []), throwsFormatException);
      expect(SetupCode.canUseBareToken(const []), isFalse);
      expect(SetupCode.canUseBareToken(builtIn), isTrue);
    });

    test('is refused on the iPhone when no built-in address is https', () {
      expect(() => SetupCode.parse('pd_abc', builtInUrls: const ['http://192.168.1.10:8790'], httpsOnly: true), throwsFormatException);
    });

    test('a setup code still uses its own addresses', () {
      final c = SetupCode.parse('{"v":1,"urls":["https://b.ts.net"],"token":"pd_x","name":"a"}', builtInUrls: builtIn);
      expect(c.urls, [Uri.parse('https://b.ts.net')]);
    });
  });
}

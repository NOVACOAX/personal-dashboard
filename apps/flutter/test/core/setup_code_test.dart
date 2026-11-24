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
}

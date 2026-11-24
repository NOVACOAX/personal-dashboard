import 'dart:convert';

/// What Dashboard › Settings › Devices shows as a QR (and as text) after making a device token:
/// `{"v":1,"urls":[…],"token":"pd_…","name":"…"}` (server `setupCode`).
class SetupCode {
  const SetupCode({required this.urls, required this.token, required this.name});

  /// Addresses to try in order: Tailscale first, then the home network.
  final List<Uri> urls;
  final String token;
  final String name;

  static const _bad = FormatException('Not a dashboard setup code');

  /// [httpsOnly]: on the iPhone, iOS refuses plain http (ATS), so only the Tailscale address is kept.
  static SetupCode parse(String raw, {bool httpsOnly = false}) {
    Object? json;
    try {
      json = jsonDecode(raw.trim());
    } on FormatException {
      throw _bad;
    }
    if (json is! Map || json['v'] != 1) throw _bad;
    final urls = json['urls'];
    final token = json['token'];
    final name = json['name'];
    if (urls is! List || urls.isEmpty || token is! String || !token.startsWith('pd_') || name is! String) throw _bad;
    final parsed = <Uri>[];
    for (final u in urls) {
      final uri = u is String ? Uri.tryParse(u) : null;
      if (uri == null || (uri.scheme != 'https' && uri.scheme != 'http') || uri.host.isEmpty) throw _bad;
      if (!httpsOnly || uri.scheme == 'https') parsed.add(uri);
    }
    if (parsed.isEmpty) throw _bad;
    return SetupCode(urls: parsed, token: token, name: name);
  }
}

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

  /// The dashboard's addresses built into this copy of Hearth (`--dart-define-from-file=hearth.local.json`, see
  /// hearth.example.json). With them, a token on its own is enough to set Hearth up; without them (a build for someone
  /// else's server), only a setup code carries the addresses.
  static const builtIn = String.fromEnvironment('HEARTH_URLS');
  static List<String> get builtInUrls => builtIn.split(',').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();

  /// Whether a bare `pd_…` token can be pasted instead of the setup code.
  static bool canUseBareToken([List<String>? urls]) => (urls ?? builtInUrls).isNotEmpty;

  /// [httpsOnly]: on the iPhone, iOS refuses plain http (ATS), so only the Tailscale address is kept.
  /// [builtInUrls]: the addresses a bare token uses (by default, the ones built into this copy).
  static SetupCode parse(String raw, {bool httpsOnly = false, List<String>? builtInUrls}) {
    final bare = raw.trim();
    if (bare.startsWith('pd_') && !bare.contains(RegExp(r'\s'))) {
      final urls = builtInUrls ?? SetupCode.builtInUrls;
      if (urls.isEmpty) throw _bad;
      return SetupCode(urls: _urls(urls, httpsOnly), token: bare, name: 'Hearth');
    }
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
    return SetupCode(urls: _urls(urls, httpsOnly), token: token, name: name);
  }

  static List<Uri> _urls(List<Object?> urls, bool httpsOnly) {
    final parsed = <Uri>[];
    for (final u in urls) {
      final uri = u is String ? Uri.tryParse(u) : null;
      if (uri == null || (uri.scheme != 'https' && uri.scheme != 'http') || uri.host.isEmpty) throw _bad;
      if (!httpsOnly || uri.scheme == 'https') parsed.add(uri);
    }
    if (parsed.isEmpty) throw _bad;
    return parsed;
  }
}

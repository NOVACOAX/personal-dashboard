/// Small local values a collector remembers between runs (icons already sent, the backfill position). The app
/// keeps them in its local database (`AppDb`); tests use [MemoryKv].
abstract class KeyValueStore {
  Future<String?> get(String key);
  Future<void> set(String key, String value);
}

class MemoryKv implements KeyValueStore {
  final _m = <String, String>{};
  @override
  Future<String?> get(String key) async => _m[key];
  @override
  Future<void> set(String key, String value) async => _m[key] = value;
}

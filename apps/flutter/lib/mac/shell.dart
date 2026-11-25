import 'dart:io';

/// Runs a program (launchctl, git, the re-sign script). Tests use a fake.
abstract class Shell {
  Future<({int code, String out})> run(String exe, List<String> args, {Map<String, String>? env});
}

class ProcessShell implements Shell {
  const ProcessShell();

  @override
  Future<({int code, String out})> run(String exe, List<String> args, {Map<String, String>? env}) async {
    final r = await Process.run(exe, args, environment: env);
    return (code: r.exitCode, out: '${r.stdout}${r.stderr}');
  }
}

import 'usage_channel.dart';

/// One stretch of one app in the foreground.
class AppSession {
  AppSession({required this.pkg, required this.start, required this.end});
  final String pkg;
  final DateTime start;
  DateTime end;
}

/// Screens of one app that follow each other this closely are one session (Android pauses one activity and
/// resumes the next).
const _sameAppGap = Duration(seconds: 2);
const _min = Duration(seconds: 1);
const _max = Duration(hours: 24);

/// Turns Android usage events into app sessions. An app's session runs from its RESUMED to its own PAUSED; another
/// app coming to the front, the screen going off or the device shutting down also ends it. A session still open
/// at [windowEnd] ends there (the next run re-sends it longer, with the same start, so it updates in place).
/// Sessions under 1 s or over 24 h, and packages in [ignore] (the launcher), are left out.
List<AppSession> sessionize(List<UsageEvent> events, {required DateTime windowEnd, Set<String> ignore = const {}}) {
  // By time, keeping Android's own order for events in the same millisecond (a screen switch inside an app is a
  // PAUSED and a RESUMED at once). Dart's sort isn't stable, so the position breaks ties: every run must split the
  // same events the same way, or a visit is stored twice under two starts.
  final indexed = events.indexed.toList()..sort((a, b) => a.$2.ts.compareTo(b.$2.ts) != 0 ? a.$2.ts.compareTo(b.$2.ts) : a.$1.compareTo(b.$1));
  final sorted = [for (final (_, e) in indexed) e];
  final out = <AppSession>[];
  String? openPkg;
  DateTime? openAt;

  void close(DateTime at) {
    if (openPkg == null) return;
    final pkg = openPkg!;
    final start = openAt!;
    openPkg = null;
    openAt = null;
    if (ignore.contains(pkg) || !at.isAfter(start)) return;
    final last = out.isEmpty ? null : out.last;
    if (last != null && last.pkg == pkg && start.difference(last.end) <= _sameAppGap) {
      last.end = at;
    } else {
      out.add(AppSession(pkg: pkg, start: start, end: at));
    }
  }

  for (final e in sorted) {
    if (e.ts.isAfter(windowEnd)) break;
    switch (e.type) {
      case UsageEvent.activityResumed:
        if (openPkg == e.pkg) continue;
        close(e.ts);
        openPkg = e.pkg;
        openAt = e.ts;
      case UsageEvent.activityPaused:
        if (openPkg == e.pkg) close(e.ts);
      case UsageEvent.screenNonInteractive:
      case UsageEvent.deviceShutdown:
        close(e.ts);
    }
  }
  close(windowEnd);
  return out.where((s) {
    final d = s.end.difference(s.start);
    return d >= _min && d <= _max;
  }).toList();
}

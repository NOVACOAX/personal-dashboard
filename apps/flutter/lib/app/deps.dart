import 'dart:io';

import 'package:http/http.dart' as http;

import '../collectors/health/health_channel.dart';
import '../collectors/screen_time/usage_channel.dart';
import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../core/kv.dart';
import '../core/outbox.dart';
import '../habits/habits_repo.dart';
import '../sync/sync_runner.dart';
import 'platform.dart';
import '../mac/day_extras.dart';
import '../mac/eye_breaks.dart';
import '../mac/mac_channel.dart';
import '../mac/reminder_listener.dart';
import '../mac/reminder_status.dart';
import '../mac/resign.dart';
import '../reader/services.dart';
import 'services.dart';

/// Syncing as the screens see it (the real one runs the collectors; tests fake it).
abstract class SyncService {
  Future<SyncReport?> lastReport();
  Future<bool> due();
  Future<SyncReport> syncNow(Config config);

  /// The sync running now (on open, resume or a tap), so a screen can show its result when it ends; null when idle.
  Future<SyncReport>? get running;
  Future<int> pending();
  Future<List<FailedItem>> failed();
}

class DbSyncService implements SyncService {
  DbSyncService(this.db, this.client, {this.habits});
  final AppDb db;
  final http.Client client;

  /// The screens' habits, so a sync's refresh shows on them at once.
  final HabitsRepo? habits;
  Future<SyncReport>? _running;

  @override
  Future<SyncReport>? get running => _running;

  @override
  Future<SyncReport?> lastReport() => SyncRunner(const [], Outbox(db), db).lastReport();
  @override
  Future<bool> due() => SyncRunner(const [], Outbox(db), db).due();
  @override
  Future<int> pending() => Outbox(db).pending();
  @override
  Future<List<FailedItem>> failed() => Outbox(db).failedItems();

  /// One run at a time: a second tap waits for the running one.
  @override
  Future<SyncReport> syncNow(Config config) => _running ??= () async {
        try {
          return await (await buildRunner(db, background: false, habits: habits)).runAll(Api(config, client: client), config);
        } finally {
          _running = null;
        }
      }();
}

/// The Mac's reminders, for the Sync screen's Reminders card: the ntfy listener, the cached status and the eye-break
/// clock.
class MacReminders {
  const MacReminders({required this.listener, required this.status, required this.eyes});
  final ReminderListener listener;
  final ReminderStatusRepo status;
  final EyeBreakClock eyes;
}

/// Everything the screens need, in one place so tests can swap any of it.
class AppDeps {
  AppDeps({
    required this.configs,
    required this.client,
    required this.kv,
    required this.sync,
    required this.usage,
    required this.health,
    required this.onFirstSetup,
    required this.now,
    required this.habits,
    this.onDisconnect,
    this.initialWidgetUri,
    this.widgetUris,
    this.networkUp,
    this.platform = AppPlatform.android,
    this.drainWidgets,
    this.appGroup,
    this.dayExtras,
    this.openWeb,
    this.mac,
    this.resign = const [],
    this.reminders,
    Future<Directory> Function()? booksDir,
  }) : _booksDir = booksDir;

  /// Where downloaded books go (tests pass a temporary folder).
  final Future<Directory> Function()? _booksDir;

  final ConfigStore configs;
  final http.Client client;
  final KeyValueStore kv;
  final SyncService sync;
  final UsageSource usage;
  final HealthSource health;

  /// After the phone is first connected (schedules the hourly background sync).
  final Future<void> Function() onFirstSetup;
  final Future<void> Function()? onDisconnect;
  final DateTime Function() now;

  /// Today's habits: the cache, the taps waiting to send, and the taps themselves.
  final HabitsRepo habits;

  /// The home-screen widget link that opened the app (`homewidget://timer/stop`), and later ones while it runs.
  final Future<Uri?> Function()? initialWidgetUri;
  final Stream<Uri?>? widgetUris;

  /// True each time the phone gets a network back: taps that waited offline go out then (spec §7.2: on reconnect).
  final Stream<bool>? networkUp;

  /// The phone this runs on: the iPhone has Apple Health and Live app tracking instead of Usage access.
  final AppPlatform platform;

  /// The iPhone: moves what the widgets and the Shortcuts action queued in the App Group into the outbox.
  final Future<void> Function()? drainWidgets;

  /// The iPhone's App Group container, shared with the widgets and the Shortcuts action (null elsewhere).
  final Future<Directory?> Function()? appGroup;

  /// The Mac: the wide Today's extra data, cached (null on the phones).
  final DayExtrasRepo? dayExtras;

  /// The Mac: opens a dashboard page in the browser.
  final void Function(Uri url)? openWeb;

  /// The Mac's own channel (window, widgets, the helper); null on the phones.
  final MacChannel? mac;

  /// The Mac: the iPhone apps it re-signs (the Sync screen's cards); empty on the phones.
  final List<ResignJob> resign;

  /// The Mac: its reminders (the Sync screen's card); null on the phones.
  final MacReminders? reminders;

  Api api(Config c) => Api(c, client: client);

  /// Hearth's Kavita reader (build 5): the library, Kavita through the dashboard, the reading log.
  late final ReaderServices reader = ReaderServices(api: habits.api, kv: kv, db: habits.db, now: now, covers: habits.covers, afterLog: habits.sync, booksDir: _booksDir);
}

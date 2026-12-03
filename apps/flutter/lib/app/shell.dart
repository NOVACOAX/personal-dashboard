import 'dart:async';

import 'package:flutter/material.dart';

import '../core/config.dart';
import '../features/habits/habits_screen.dart';
import '../features/home/home_screen.dart';
import '../features/reading/page_sheet.dart';
import '../features/reading/library_screen.dart';
import '../features/settings/live_tracking_screen.dart';
import '../features/settings/settings_screen.dart';
import '../features/status/status_screen.dart';
import '../presence/foreground_ping.dart';
import 'deps.dart';

/// From this width a Mac window's bottom bar becomes a navigation rail and Today gets its second column. The phones
/// keep their layout whatever their width (Android in landscape included).
const wideBreakpoint = 700.0;

/// From this width a Mac window's Habits shows the list and a habit's detail side by side.
const twoPaneBreakpoint = 900.0;

/// The app once connected: Today, Habits, Reading (the library: Kavita books in Hearth's reader, paper books with the timer)
/// and Settings, on a Material 3 navigation bar (approved build 2 mockups, decision 1).
class MainShell extends StatefulWidget {
  const MainShell({super.key, required this.deps, required this.config, this.syncOnOpen = false});
  final AppDeps deps;
  final Config config;
  final bool syncOnOpen;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> with WidgetsBindingObserver {
  var _tab = 0;
  StreamSubscription<String>? _notices;
  StreamSubscription<Uri?>? _links;
  StreamSubscription<bool>? _network;
  StreamSubscription<Object?>? _needs;

  /// The phones' "in use now" ping while Hearth is in the foreground (the Mac reports real idle time instead).
  ForegroundPing? _ping;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // What the dashboard refused (a start while another timer ran) is said here, wherever the person is.
    _notices = widget.deps.habits.notices.listen((_) => unawaited(_showNotice()));
    _links = widget.deps.widgetUris?.listen((u) => unawaited(_openLink(u)));
    // Back online: send what waited and refresh, without waiting for the next open or the hourly job.
    _network = widget.deps.networkUp?.listen((up) {
      if (up) unawaited(widget.deps.habits.sync().catchError((_) {}));
    });
    // The Mac: a job that needs the user opens Settings › Sync, where its card is.
    _needs = widget.deps.mac?.events.where((e) => e.kind == 'sync').listen((_) => unawaited(_openSync()));
    if (!widget.deps.platform.isMac) {
      _ping = ForegroundPing(api: () async => widget.deps.api(widget.config), now: widget.deps.now)..attach();
    }
    unawaited(_onLaunch());
  }

  var _syncOpen = false;
  Future<void> _openSync() async {
    if (!mounted || _syncOpen) return;
    setState(() => _tab = 3);
    _syncOpen = true;
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => StatusScreen(deps: widget.deps, config: widget.config)));
    _syncOpen = false;
  }

  /// Back in the app: today's habits and the timer may have changed elsewhere (the web, the widgets).
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_takeQueuedThenRefresh());
  }

  /// The iPhone widgets' taps made while the app was closed go into the outbox first, so the refresh shows them.
  Future<void> _takeQueuedThenRefresh() async {
    try {
      await widget.deps.drainWidgets?.call();
    } catch (_) {
      // A bad queue never stops the refresh.
    }
    // The Shortcuts action's app picker follows the dashboard's doom-scroll list.
    if (widget.deps.platform.isIos) unawaited(cacheTrackedApps(widget.deps, widget.config));
    await widget.deps.habits.refresh().catchError((_) => null);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_notices?.cancel());
    unawaited(_links?.cancel());
    unawaited(_network?.cancel());
    unawaited(_needs?.cancel());
    _ping?.detach();
    super.dispose();
  }

  Future<void> _showNotice() async {
    final n = await widget.deps.habits.takeNotice();
    if (n == null || !mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(n)));
  }

  /// On launch: a notice left by the widgets, the widget link that opened the app, and the page question if the
  /// timer is waiting for it.
  Future<void> _onLaunch() async {
    await _takeQueuedThenRefresh();
    await _showNotice();
    final link = await widget.deps.initialWidgetUri?.call();
    if (link != null) return _openLink(link);
    final timer = (await widget.deps.habits.current())?.timer;
    if (!mounted || timer == null || !timer.needsPage) return;
    await showPageSheet(context, widget.deps, timer);
  }

  /// A widget button that needs the app: the timer's Stop (a widget can't take a number) and "Give the page".
  /// The link carries the timer's start (`?t=` epoch ms): a link from an older timer, or one already handled (Android
  /// re-delivers the link that opened the app after a restart), does nothing.
  Future<void> _openLink(Uri? uri) async {
    final action = '${uri?.host ?? ''}${uri?.path ?? ''}';
    if (uri == null || !action.startsWith('timer/')) return;
    final h = widget.deps.habits;
    if (await h.linkHandled(uri)) return;
    await h.markLinkHandled(uri);
    var timer = (await h.current())?.timer;
    if (timer == null) return;
    final t = int.tryParse(uri.queryParameters['t'] ?? '');
    if (t != null && t != timer.startedAt.millisecondsSinceEpoch) return;
    if (mounted) setState(() => _tab = 2);
    if (action == 'timer/stop' && !timer.needsPage) {
      await widget.deps.habits.stopTimer();
      timer = (await widget.deps.habits.current())?.timer;
    }
    if (!mounted || timer == null || !timer.needsPage) return;
    await showPageSheet(context, widget.deps, timer);
  }

  void _select(int i) {
    setState(() => _tab = i);
    if (i == 2) unawaited(widget.deps.habits.refresh().catchError((_) => null));
  }

  static const _dests = [
    (Icons.today_outlined, Icons.today, 'Today'),
    (Icons.checklist, Icons.checklist, 'Habits'),
    (Icons.menu_book_outlined, Icons.menu_book, 'Reading'),
    (Icons.settings_outlined, Icons.settings, 'Settings'),
  ];

  @override
  Widget build(BuildContext context) {
    final d = widget.deps, c = widget.config;
    final pages = IndexedStack(index: _tab, children: [
      HomeScreen(
        deps: d,
        config: c,
        syncOnOpen: widget.syncOnOpen,
        onOpenHabit: (h) => openHabit(context, d, h),
      ),
      HabitsScreen(deps: d),
      LibraryScreen(deps: d, config: c, visible: _tab == 2),
      SettingsScreen(deps: d, config: c),
    ]);
    return LayoutBuilder(builder: (context, box) {
      if (d.platform.isMac && box.maxWidth >= wideBreakpoint) {
        return Scaffold(
          body: Row(children: [
            NavigationRail(
              selectedIndex: _tab,
              onDestinationSelected: _select,
              labelType: NavigationRailLabelType.all,
              groupAlignment: -1,
              destinations: [
                for (final (icon, selected, label) in _dests)
                  NavigationRailDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: Text(label)),
              ],
            ),
            VerticalDivider(width: 1, thickness: 1, color: Theme.of(context).colorScheme.outlineVariant.withValues(alpha: .5)),
            Expanded(child: pages),
          ]),
        );
      }
      return Scaffold(
        body: pages,
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: _select,
          destinations: [
            for (final (icon, selected, label) in _dests) NavigationDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: label),
          ],
        ),
      );
    });
  }
}

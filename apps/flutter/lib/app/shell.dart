import 'package:flutter/material.dart';

import '../core/config.dart';
import '../features/habits/habits_screen.dart';
import '../features/home/home_screen.dart';
import '../features/reading/timer_screen.dart';
import '../features/settings/settings_screen.dart';
import 'deps.dart';

/// The app once connected: Today, Habits, Reading (the paper-book timer until the reader app joins it in build 5)
/// and Settings, on a Material 3 navigation bar (approved build 2 mockups, decision 1).
class MainShell extends StatefulWidget {
  const MainShell({super.key, required this.deps, required this.config, this.syncOnOpen = false});
  final AppDeps deps;
  final Config config;
  final bool syncOnOpen;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  var _tab = 0;

  @override
  Widget build(BuildContext context) {
    final d = widget.deps, c = widget.config;
    return Scaffold(
      body: IndexedStack(index: _tab, children: [
        HomeScreen(
          deps: d,
          config: c,
          syncOnOpen: widget.syncOnOpen,
          onOpenHabit: (h) => openHabit(context, d, h),
          onOpenPlants: () => openPlants(context, d),
        ),
        HabitsScreen(deps: d),
        TimerScreen(deps: d, config: c),
        SettingsScreen(deps: d, config: c),
      ]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.today_outlined), selectedIcon: Icon(Icons.today), label: 'Today'),
          NavigationDestination(icon: Icon(Icons.checklist), label: 'Habits'),
          NavigationDestination(icon: Icon(Icons.menu_book_outlined), selectedIcon: Icon(Icons.menu_book), label: 'Reading'),
          NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Settings'),
        ],
      ),
    );
  }
}

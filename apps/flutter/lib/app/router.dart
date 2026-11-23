import 'package:flutter/material.dart';

import '../core/config.dart';
import '../features/home/home_screen.dart';
import '../features/setup/setup_screen.dart';
import 'deps.dart';

/// Setup when the phone isn't connected yet, else Home.
class AppRoot extends StatelessWidget {
  const AppRoot({super.key, required this.deps});
  final AppDeps deps;

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Config?>(
      future: deps.configs.load(),
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) return const Scaffold();
        final config = snap.data;
        return config == null ? SetupScreen(deps: deps) : HomeScreen(deps: deps, config: config);
      },
    );
  }
}

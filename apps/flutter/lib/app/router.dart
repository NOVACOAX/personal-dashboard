import 'package:flutter/material.dart';

import '../core/config.dart';

import '../features/setup/setup_screen.dart';
import 'deps.dart';
import 'shell.dart';

/// Setup when the phone isn't connected yet, else the app with its bottom bar.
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
        return config == null ? SetupScreen(deps: deps) : MainShell(deps: deps, config: config);
      },
    );
  }
}

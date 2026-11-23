import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../core/config.dart';

/// The paper-book timer (built in Task 8).
class TimerScreen extends StatelessWidget {
  const TimerScreen({super.key, required this.deps, required this.config});
  final AppDeps deps;
  final Config config;
  @override
  Widget build(BuildContext context) => const Scaffold(body: SafeArea(child: Center(child: Text('Reading'))));
}

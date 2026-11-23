import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../habits/models.dart';

/// Every habit with its streak (built in Task 7).
class HabitsScreen extends StatelessWidget {
  const HabitsScreen({super.key, required this.deps});
  final AppDeps deps;
  @override
  Widget build(BuildContext context) => const Scaffold(body: SafeArea(child: Center(child: Text('Habits'))));
}

void openHabit(BuildContext context, AppDeps deps, HabitCard habit) {}
void openPlants(BuildContext context, AppDeps deps) {}

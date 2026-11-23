import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/material.dart';

import 'app/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const PersonalDashboardApp());
}

class PersonalDashboardApp extends StatelessWidget {
  const PersonalDashboardApp({super.key, this.home});

  /// The first screen; the router (Task 10) picks it from the stored config.
  final Widget? home;

  @override
  Widget build(BuildContext context) {
    return DynamicColorBuilder(
      builder: (light, dark) => MaterialApp(
        title: 'Dashboard',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Brightness.light, light),
        darkTheme: buildTheme(Brightness.dark, dark),
        themeMode: ThemeMode.system,
        home: home ?? const Scaffold(body: Center(child: Text('Dashboard'))),
      ),
    );
  }
}

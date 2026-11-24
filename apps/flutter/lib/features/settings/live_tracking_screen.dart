import 'package:flutter/material.dart';

import '../../app/deps.dart';

/// Key-value entry: the last app event the dashboard got from the Shortcuts automation ("Instagram closed 10:41").
const liveLastKey = 'live.last';

Future<void> openLiveTracking(BuildContext context, AppDeps deps) =>
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => LiveTrackingScreen(deps: deps)));

/// Settings › Live app tracking (iPhone): how to make the two Shortcuts automations that run Hearth's
/// "Log app event" action when a doom-scroll app opens or closes.
class LiveTrackingScreen extends StatelessWidget {
  const LiveTrackingScreen({super.key, required this.deps});
  final AppDeps deps;

  @override
  Widget build(BuildContext context) {
    return Scaffold(appBar: AppBar(title: const Text('Live app tracking')));
  }
}

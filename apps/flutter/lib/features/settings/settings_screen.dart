import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../app/router.dart';
import '../../core/config.dart';
import '../reading/downloads_screen.dart';
import '../setup/permissions_screen.dart';
import 'live_tracking_screen.dart';
import '../status/status_screen.dart';

/// The Settings tab: permissions, sync, and disconnecting the phone.
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key, required this.deps, required this.config});
  final AppDeps deps;
  final Config config;

  Future<void> _disconnect(BuildContext context) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Disconnect this phone?'),
        content: const Text('The phone stops sending data. What the dashboard already has stays there. To connect again, scan a new code.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(c).pop(false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.of(c).pop(true), child: const Text('Disconnect')),
        ],
      ),
    );
    if (yes != true) return;
    await deps.configs.clear();
    await deps.onDisconnect?.call();
    if (!context.mounted) return;
    await Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => AppRoot(deps: deps)), (_) => false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(children: [
        ListTile(
          leading: const Icon(Icons.verified_user_outlined),
          title: const Text('Permissions'),
          subtitle: Text(deps.platform.isIos ? 'Apple Health and Live app tracking' : 'Usage access and Health Connect'),
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => PermissionsScreen(deps: deps, onDone: (c) => Navigator.of(c).pop()))),
        ),
        if (deps.platform.isIos)
          ListTile(
            leading: const Icon(Icons.bolt),
            title: const Text('Live app tracking'),
            subtitle: const Text('Doom-scroll apps opening and closing, through Shortcuts'),
            onTap: () => openLiveTracking(context, deps),
          ),
        ListTile(
          leading: const Icon(Icons.download_done),
          title: const Text('Downloads'),
          subtitle: const Text('Books kept to read with no network'),
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DownloadsScreen(deps: deps))),
        ),
        ListTile(
          leading: const Icon(Icons.sync),
          title: const Text('Sync'),
          subtitle: const Text('What was sent, and problems'),
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => StatusScreen(deps: deps, config: config))),
        ),
        ListTile(
          leading: const Icon(Icons.link_off),
          title: const Text('Disconnect this phone'),
          subtitle: Text('Connected as ${config.deviceName}'),
          onTap: () => _disconnect(context),
        ),
      ]),
    );
  }
}

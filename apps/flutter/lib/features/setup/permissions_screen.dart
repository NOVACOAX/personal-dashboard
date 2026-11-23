import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../collectors/health/health_channel.dart';

/// Usage access and Health Connect, each with its state and a way to turn it on. Shown after setup and from Sync.
class PermissionsScreen extends StatefulWidget {
  const PermissionsScreen({super.key, required this.deps, required this.onDone, this.firstRun = false});
  final AppDeps deps;
  final void Function(BuildContext context) onDone;
  final bool firstRun;
  @override
  State<PermissionsScreen> createState() => _PermissionsScreenState();
}

class _PermissionsScreenState extends State<PermissionsScreen> with WidgetsBindingObserver {
  bool? _usage;
  String? _health;
  Set<String> _granted = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _check();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Coming back from Settings or Health Connect: look again.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _check();
  }

  Future<void> _check() async {
    final usage = await widget.deps.usage.hasAccess();
    final health = await widget.deps.health.status();
    final granted = health == 'installed' ? await widget.deps.health.granted() : <String>{};
    if (!mounted) return;
    setState(() {
      _usage = usage;
      _health = health;
      _granted = granted;
    });
  }

  Future<void> _askHealth() async {
    if (_health != 'installed') {
      await widget.deps.health.openSettings();
      return;
    }
    try {
      await widget.deps.health.requestPermissions();
    } catch (_) {
      // Fall back to Health Connect's own screen.
      await widget.deps.health.openSettings();
    }
    await _check();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final scheme = t.colorScheme;
    final good = context.dataColors.good;
    final anyHealth = HealthPerm.metric.values.any(_granted.contains);
    final allHealth = [...HealthPerm.metric.values, HealthPerm.workouts].every(_granted.contains);
    final history = _granted.contains(HealthPerm.history);

    Widget row({required IconData icon, required String title, required String sub, Color? subColor, Widget? trailing}) => ListTile(
      minVerticalPadding: 12,
      leading: CircleAvatar(backgroundColor: scheme.secondaryContainer, foregroundColor: scheme.onSecondaryContainer, child: Icon(icon)),
      title: Text(title),
      subtitle: Text(sub, style: subColor == null ? null : TextStyle(color: subColor)),
      trailing: trailing,
    );
    Widget turnOn(String label, VoidCallback onPressed) => FilledButton.tonal(onPressed: onPressed, child: Text(label));
    final on = Icon(Icons.check_circle, color: good);

    final String healthSub;
    Widget? healthTrailing;
    Color? healthColor;
    switch (_health) {
      case null:
        healthSub = 'Checking…';
      case 'not_installed':
        healthSub = 'Not installed';
        healthTrailing = turnOn('Install', _askHealth);
      case 'update_needed':
        healthSub = 'Needs an update';
        healthTrailing = turnOn('Update', _askHealth);
      default:
        if (!anyHealth) {
          healthSub = 'Not allowed — steps, heart rate, weight, workouts';
          healthTrailing = turnOn('Turn on', _askHealth);
        } else if (!history) {
          healthSub = 'Allowed · last 30 days only';
          healthTrailing = turnOn('Allow past data', _askHealth);
        } else if (!allHealth) {
          healthSub = 'Partly allowed';
          healthTrailing = turnOn('Allow all', _askHealth);
        } else {
          healthSub = 'On';
          healthColor = good;
          healthTrailing = on;
        }
    }

    return Scaffold(
      appBar: widget.firstRun ? null : AppBar(),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: ListView(
                children: [
                  Padding(
                    padding: EdgeInsets.fromLTRB(16, widget.firstRun ? 40 : 0, 16, 16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('What to collect', style: t.textTheme.headlineMedium),
                        const SizedBox(height: 8),
                        Text(
                          'Android needs your OK for each. You can change these any time.',
                          style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                        ),
                      ],
                    ),
                  ),
                  row(
                    icon: Icons.phone_android,
                    title: 'Usage access',
                    sub: _usage == null ? 'Checking…' : (_usage! ? 'On' : 'Off — needed for screen time'),
                    subColor: _usage == true ? good : null,
                    trailing: _usage == false ? turnOn('Turn on', widget.deps.usage.openAccessSettings) : (_usage == true ? on : null),
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  row(
                    icon: Icons.favorite_outline,
                    title: 'Health Connect',
                    sub: healthSub,
                    subColor: healthColor,
                    trailing: healthTrailing,
                  ),
                  const Divider(indent: 16, endIndent: 16),
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: Card.filled(
                      color: scheme.surfaceContainerLow,
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(Icons.history, color: scheme.onSurfaceVariant),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text.rich(
                                const TextSpan(
                                  children: [
                                    TextSpan(text: 'In Health Connect, also allow '),
                                    TextSpan(
                                      text: '"Access past data"',
                                      style: TextStyle(fontWeight: FontWeight.w600),
                                    ),
                                    TextSpan(text: ' so the app can bring in more than the last 30 days.'),
                                  ],
                                ),
                                style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                    onPressed: () => widget.onDone(context),
                    child: const Text('Continue'),
                  ),
                  if (widget.firstRun) ...[
                    const SizedBox(height: 8),
                    TextButton(onPressed: () => widget.onDone(context), child: const Text('Skip for now')),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

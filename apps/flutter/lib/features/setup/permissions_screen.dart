import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../collectors/health/health_channel.dart';
import '../settings/live_tracking_screen.dart';

/// What the phone collects, each with its state and a way to turn it on. Shown after setup and from Sync.
/// Android: Usage access and Health Connect. iPhone: Apple Health and Live app tracking (Shortcuts).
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

  /// The last app event the dashboard got from the Shortcuts automation, as the Live app tracking screen saw it.
  String? _liveLast;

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
    // The Mac has nothing to allow here: its screen time is read by the helper inside Hearth.
    if (widget.deps.platform.isMac) return;
    final ios = widget.deps.platform.isIos;
    final usage = ios ? null : await widget.deps.usage.hasAccess();
    final health = await widget.deps.health.status();
    final granted = health == 'installed' ? await widget.deps.health.granted() : <String>{};
    final live = ios ? await widget.deps.kv.get(liveLastKey) : null;
    if (!mounted) return;
    setState(() {
      _usage = usage;
      _health = health;
      _granted = granted;
      _liveLast = live;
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

  Future<void> _askAppleHealth() async {
    try {
      await widget.deps.health.requestPermissions();
    } catch (_) {
      // The sheet failed to show: the Health app is where it can be changed.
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

    final ios = widget.deps.platform.isIos;
    Widget note(IconData icon, String text) => Padding(
          padding: const EdgeInsets.all(16),
          child: Card.filled(
            color: scheme.surfaceContainerLow,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(icon, color: scheme.onSurfaceVariant),
                const SizedBox(width: 12),
                Expanded(child: Text(text, style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant))),
              ]),
            ),
          ),
        );

    // iOS never tells an app what was allowed in Health: once the sheet was shown, the row says "Asked".
    List<Widget> iosRows() {
      final asked = _granted.isNotEmpty;
      return [
        row(
          icon: Icons.favorite_outline,
          title: 'Apple Health',
          sub: _health == null
              ? 'Checking…'
              : _health != 'installed'
                  ? "Apple Health isn't available on this phone"
                  : asked
                      ? 'Asked'
                      : 'Not asked yet — steps, heart rate, weight, workouts',
          trailing: _health != 'installed'
              ? null
              : asked
                  ? TextButton(onPressed: widget.deps.health.openSettings, child: const Text('Open Health'))
                  : turnOn('Turn on', _askAppleHealth),
        ),
        const Divider(indent: 16, endIndent: 16),
        row(
          icon: Icons.bolt,
          title: 'Live app tracking',
          sub: _liveLast == null ? 'Not set up — when doom-scroll apps open and close, through Shortcuts' : 'On · last: $_liveLast',
          subColor: _liveLast == null ? null : good,
          trailing: _liveLast == null ? turnOn('Set up', () => openLiveTracking(context, widget.deps)) : on,
        ),
        const Divider(indent: 16, endIndent: 16),
        if (_granted.isEmpty)
          note(Icons.history, 'Apple Health keeps everything, so Hearth sends all your past steps and workouts too, a bit at each sync.')
        else
          note(Icons.info_outline, "iOS doesn't tell apps what you allowed in Health. To check or change it: Health › your picture › Apps › Hearth."),
      ];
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
                          widget.deps.platform.isMac
                              ? 'Hearth on the Mac sends nothing of its own.'
                              : ios
                                  ? 'The iPhone asks for your OK. You can change these any time.'
                                  : 'Android needs your OK for each. You can change these any time.',
                          style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                        ),
                      ],
                    ),
                  ),
                  if (widget.deps.platform.isMac)
                    note(Icons.laptop_mac,
                        "Nothing to allow here. This Mac's and the iPhone's screen time are sent by the helper inside Hearth: its card in Settings › Sync says if it needs Full Disk Access.")
                  else if (ios) ...iosRows() else ...[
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

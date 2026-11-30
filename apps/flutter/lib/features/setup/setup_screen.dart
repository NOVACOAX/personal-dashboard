import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../app/format.dart';
import '../../app/shell.dart';
import '../../core/api.dart';
import '../../core/config.dart';
import '../../core/setup_code.dart';
import 'permissions_screen.dart';
import 'scan_screen.dart';

enum _Stage { welcome, connecting, connected, failed }

/// First open: scan (or paste) the code from the dashboard, check the token, then on to permissions.
class SetupScreen extends StatefulWidget {
  const SetupScreen({super.key, required this.deps});
  final AppDeps deps;
  @override
  State<SetupScreen> createState() => _SetupScreenState();
}

class _SetupScreenState extends State<SetupScreen> {
  var _stage = _Stage.welcome;
  String _message = '';
  String? _lastCode;
  Config? _config;

  Future<void> _scan() async {
    final raw = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const ScanScreen()));
    if (raw == null || !mounted) return;
    try {
      SetupCode.parse(raw, httpsOnly: widget.deps.platform.isIos);
    } on FormatException {
      setState(() {
        _stage = _Stage.failed;
        _message = "That QR code isn't a dashboard code";
      });
      return;
    }
    await _connect(raw);
  }

  Future<void> _paste() async {
    final raw = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _PasteSheet(httpsOnly: widget.deps.platform.isIos),
    );
    if (raw != null) await _connect(raw);
  }

  Future<void> _connect(String raw) async {
    _lastCode = raw;
    final code = SetupCode.parse(raw, httpsOnly: widget.deps.platform.isIos);
    setState(() => _stage = _Stage.connecting);
    final installId = await widget.deps.configs.installId();
    final config = Config(urls: code.urls, token: code.token, deviceName: code.name, installId: installId);
    final api = widget.deps.api(config);
    try {
      final who = await api.get('/api/app/whoami');
      final name = ((who['device'] as Map?)?['name'] as String?) ?? code.name;
      final saved = Config(urls: code.urls, token: code.token, deviceName: name, installId: installId);
      await widget.deps.configs.save(saved);
      if (!mounted) return;
      setState(() {
        _config = saved;
        _stage = _Stage.connected;
        _message = 'Connected as $name, via ${viaName(api.activeBase?.toString())}';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _stage = _Stage.failed;
        _message = e.status == 401
            ? "The dashboard didn't accept this token — make a new one in Settings"
            : 'The dashboard answered with an error (${e.status}): ${e.message}';
      });
    } on ApiUnreachable {
      if (!mounted) return;
      setState(() {
        _stage = _Stage.failed;
        // The iPhone has only the Tailscale address (iOS refuses plain http).
        _message = widget.deps.platform.isIos ? 'Turn on Tailscale to reach your dashboard' : "Couldn't reach the dashboard. Check Tailscale or your Wi-Fi.";
      });
    }
  }

  Future<void> _continue() async {
    final config = _config!;
    await widget.deps.onFirstSetup();
    if (!mounted) return;
    await Navigator.of(context).pushReplacement(MaterialPageRoute(
      builder: (_) => PermissionsScreen(
        deps: widget.deps,
        firstRun: true,
        onDone: (ctx) => Navigator.of(ctx).pushAndRemoveUntil(
          MaterialPageRoute(builder: (_) => MainShell(deps: widget.deps, config: config, syncOnOpen: true)),
          (_) => false,
        ),
      ),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final scheme = t.colorScheme;
    Widget hero(IconData icon, {double radius = 24}) => Container(
          width: 72,
          height: 72,
          decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(radius)),
          child: Icon(icon, size: 40, color: scheme.onPrimaryContainer),
        );

    final mac = widget.deps.platform.isMac;
    final Widget body = switch (_stage) {
      _Stage.welcome when mac => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: 72),
            Align(alignment: Alignment.centerLeft, child: hero(Icons.dashboard_outlined)),
            const SizedBox(height: 16),
            Text('Connect this Mac to your dashboard', style: t.textTheme.headlineMedium),
            const SizedBox(height: 16),
            Text.rich(
              TextSpan(children: [
                const TextSpan(text: 'Make a token named '),
                const TextSpan(text: 'hearth-mac', style: TextStyle(fontWeight: FontWeight.w600)),
                const TextSpan(text: ' in '),
                const TextSpan(text: 'Dashboard › Settings › Devices', style: TextStyle(fontWeight: FontWeight.w600)),
                TextSpan(text: SetupCode.canUseBareToken() ? ', then paste its token (or the setup code under its QR code) here.' : ', copy the setup code under its QR code and paste it here.'),
              ]),
              style: t.textTheme.bodyLarge?.copyWith(color: scheme.onSurfaceVariant),
            ),
            const SizedBox(height: 24),
            _PasteSheet(httpsOnly: false, onCode: (c) => unawaited(_connect(c))),
            const Spacer(),
          ],
        ),
      _Stage.welcome => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: 72),
            Align(alignment: Alignment.centerLeft, child: hero(Icons.dashboard_outlined)),
            const SizedBox(height: 16),
            Text('Connect this phone to your dashboard', style: t.textTheme.headlineMedium),
            const SizedBox(height: 16),
            Text.rich(
              TextSpan(children: [
                const TextSpan(text: 'Scan the code in '),
                TextSpan(text: 'Dashboard › Settings › Devices', style: const TextStyle(fontWeight: FontWeight.w600)),
                const TextSpan(text: '. The phone then sends its screen time and Health Connect data there every hour.'),
              ]),
              style: t.textTheme.bodyLarge?.copyWith(color: scheme.onSurfaceVariant),
            ),
            const Spacer(),
            FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
              onPressed: _scan,
              icon: const Icon(Icons.qr_code_scanner),
              label: const Text('Scan code'),
            ),
            const SizedBox(height: 8),
            TextButton(onPressed: _paste, child: Text(SetupCode.canUseBareToken() ? 'Paste token' : 'Paste instead')),
          ],
        ),
      _Stage.connecting => Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const SizedBox(width: 48, height: 48, child: CircularProgressIndicator(strokeWidth: 4)),
            const SizedBox(height: 16),
            Text('Connecting to your dashboard…', style: t.textTheme.headlineSmall, textAlign: TextAlign.center),
            const SizedBox(height: 8),
            Text('Trying Tailscale', style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant)),
          ],
        ),
      _Stage.connected => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Spacer(),
            Center(child: hero(Icons.check, radius: 36)),
            const SizedBox(height: 16),
            Text('Connected', style: t.textTheme.headlineSmall, textAlign: TextAlign.center),
            const SizedBox(height: 8),
            Text(_message, style: t.textTheme.bodyLarge?.copyWith(color: scheme.onSurfaceVariant), textAlign: TextAlign.center),
            const Spacer(),
            FilledButton(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)), onPressed: _continue, child: const Text('Continue')),
          ],
        ),
      _Stage.failed => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Spacer(),
            Center(child: Icon(Icons.error_outline, size: 48, color: scheme.error)),
            const SizedBox(height: 16),
            Text(_message, style: t.textTheme.titleMedium, textAlign: TextAlign.center),
            const Spacer(),
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
              onPressed: _lastCode == null ? () => setState(() => _stage = _Stage.welcome) : () => _connect(_lastCode!),
              child: const Text('Try again'),
            ),
            const SizedBox(height: 8),
            TextButton(onPressed: () => setState(() => _stage = _Stage.welcome), child: const Text('Use another code')),
          ],
        ),
    };
    // Fills the screen on a phone; scrolls when it doesn't fit (small screens, large text).
    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight),
              child: IntrinsicHeight(child: Padding(padding: const EdgeInsets.fromLTRB(24, 0, 24, 24), child: body)),
            ),
          ),
        ),
      ),
    );
  }
}

class _PasteSheet extends StatefulWidget {
  const _PasteSheet({required this.httpsOnly, this.onCode});
  final bool httpsOnly;

  /// Set when the field sits on the welcome screen (the Mac, which has no camera) instead of in a sheet.
  final ValueChanged<String>? onCode;
  @override
  State<_PasteSheet> createState() => _PasteSheetState();
}

class _PasteSheetState extends State<_PasteSheet> {
  final _text = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _submit() {
    try {
      SetupCode.parse(_text.text, httpsOnly: widget.httpsOnly);
    } on FormatException {
      // A token on its own works only when this copy of Hearth has the dashboard's addresses built in.
      final bare = _text.text.trim().startsWith('pd_');
      setState(() => _error = bare
          ? (SetupCode.canUseBareToken() ? "That token isn't complete" : 'That is only the token. Scan the QR code, or paste the text under it, from a new token.')
          : SetupCode.canUseBareToken() ? "That isn't a token or a setup code" : "That isn't a dashboard code");
      return;
    }
    final onCode = widget.onCode;
    if (onCode != null) return onCode(_text.text);
    Navigator.of(context).pop(_text.text);
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final inline = widget.onCode != null;
    return Padding(
      padding: inline ? EdgeInsets.zero : EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!inline) ...[
            Text(SetupCode.canUseBareToken() ? 'Paste the token' : 'Paste the setup code', style: t.textTheme.headlineSmall),
            const SizedBox(height: 8),
            Text(SetupCode.canUseBareToken() ? 'The device token from Settings › Devices on the dashboard (pd_…), or the setup code under its QR code.' : 'Copy it from Settings › Devices on the dashboard (the text under the QR code).',
                style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
            const SizedBox(height: 16),
          ],
          TextField(
            controller: _text,
            autofocus: true,
            minLines: 1,
            maxLines: 4,
            style: const TextStyle(fontFamily: 'monospace'),
            decoration: InputDecoration(border: const OutlineInputBorder(), labelText: SetupCode.canUseBareToken() ? 'Token or setup code' : 'Setup code', errorText: _error, errorMaxLines: 3),
            onChanged: (_) => _error == null ? null : setState(() => _error = null),
          ),
          const SizedBox(height: 16),
          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            if (!inline) ...[
              TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
              const SizedBox(width: 8),
            ],
            FilledButton(onPressed: _submit, child: const Text('Connect')),
          ]),
        ],
      ),
    );
  }
}

# Personal Dashboard — phone app

One Flutter app for Android (now), iPhone and Mac (later builds). It sets itself up from the QR code in
Dashboard › Settings › Account › Device tokens, uploads Android screen time and Health Connect data to the dashboard
every hour and on open, and shows a glance at today. Design: `docs/superpowers/specs/2026-11-22-stage2-apps-design.md`.

Flutter is at `~/develop/flutter/bin/flutter` (not on `PATH`).

## Test

```bash
~/develop/flutter/bin/flutter test
~/develop/flutter/bin/flutter analyze
```

## Build and install on the Android phone

```bash
~/develop/flutter/bin/flutter build apk --release
~/Library/Android/sdk/platform-tools/adb install -r build/app/outputs/flutter-apk/app-release.apk
```

**Signing:** release builds are signed with this Mac's debug keystore (`~/.android/debug.keystore`). Android only
installs an update over the app when the signature matches, so keep building on this Mac (or copy that keystore to
another one). Building elsewhere means uninstalling first, which loses the app's local state (the sync status and the
health backfill position; the dashboard keeps all data).

## Layout

- `lib/core/` — setup code, config (secure storage), API client with Tailscale → LAN fallback, local database, outbox.
- `lib/collectors/` — Android screen time (`pd/usage` channel) and Health Connect (`pd/health` channel).
- `lib/sync/` — the sync runner and the hourly background job (WorkManager).
- `lib/features/` — setup, permissions, home and sync status screens (mockups:
  `docs/superpowers/specs/2026-11-22-stage2-mockups/build1.html`).
- `android/app/src/main/kotlin/app/hearth/dashboard/` — the two method channels.

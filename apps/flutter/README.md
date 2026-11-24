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

## Build and install on the iPhone (free Apple account: re-sign every 7 days)

```bash
tool/ios_resign.sh
```

Builds a release with automatic signing (team `TEAMID0000`, the bundle ids `app.hearth.dashboard` and
`app.hearth.dashboard.widgets`, App Group `group.app.hearth.dashboard`: don't change them, the free account allows only
10 new App IDs a week) and installs it over the app on the iPhone found by `xcrun devicectl`, unlocked and plugged in
or on the same Wi-Fi. It drops a cached profile with under 3 days left, so each run gives 7 more days, and prints the
new end. The app keeps its data and token. From 2 days before, the app's Today screen and the dashboard's
Settings › Account say when it stops.

- **If it lapsed:** iOS won't open Hearth until it's re-signed. Run the script; nothing is lost (the dashboard has the
  data, and the phone keeps its own until it's reinstalled).
- **First install on a phone:** Settings › General › VPN & Device Management › the Apple Development entry ›
  **Trust**, then **Verify App** (online). Trust alone fails with "invalid code signature, inadequate entitlements…".
- **Hearth Re-sign (Mac app):** `tool/install_mac_resign_app.sh` builds `~/Applications/Hearth Re-sign.app` (Hearth's
  icon; Login Items shows it by that name) and loads its daily job (`app.hearth.hearth-resign`, 20:00): with 3 days or
  less left it re-signs; double-clicked, it re-signs now. A failure shows Retry / Show Log / Later; the log is
  `~/Library/Logs/Hearth Re-sign.log` (Console). Re-run the installer from the checkout that should build the app.
- **New Xcode targets** (once): `ruby tool/ios_add_widgets.rb` adds the widget extension and the Shortcuts action.
  `swift tool/ios_icon.swift out.png` draws the 1024 px icon.

## Layout

- `lib/core/` — setup code, config (secure storage), API client with Tailscale → LAN fallback, local database, outbox.
- `lib/collectors/` — Android screen time (`pd/usage` channel) and Health Connect (`pd/health` channel).
- `lib/sync/` — the sync runner and the hourly background job (WorkManager).
- `lib/features/` — setup, permissions, home and sync status screens (mockups:
  `docs/superpowers/specs/2026-11-22-stage2-mockups/build1.html`).
- `android/app/src/main/kotlin/app/hearth/dashboard/` — the two method channels.
- `packages/pd_native/ios/` — the iPhone's `pd/health` (Apple Health) and `pd/app` channels.
- `ios/HearthWidgets/` — the iPhone widgets (WidgetKit); their buttons queue taps in the App Group
  (`lib/widgets/widget_inbox.dart` moves them into the outbox).
- `ios/Runner/LogAppEventIntent.swift` — the Shortcuts "Log app event" action (live app tracking).

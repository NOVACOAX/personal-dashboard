# Personal Dashboard — phone app

One Flutter app for Android (now), iPhone and Mac (later builds). It sets itself up from the QR code in
Dashboard › Settings › Account › Device tokens, uploads Android screen time and Health Connect data to the dashboard
every hour and on open, and shows a glance at today. Design: `docs/superpowers/specs/2026-11-22-stage2-apps-design.md`.

Flutter is at `~/develop/flutter/bin/flutter` (not on `PATH`).

## Test

```bash
~/develop/flutter/bin/flutter test
~/develop/flutter/bin/flutter analyze
node --test 'assets/reader/*.test.js'   # reader.js (needs `npm install` in assets/reader once)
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
- **Re-signing from the Mac:** Hearth on the Mac does it (see below): every day at 20:00 (or at the first moment after
  a missed 20:00) it checks, and with 3 days or less left it re-signs. Its Sync screen has "iPhone signature" with
  Re-sign now and Show Log (`~/Library/Logs/Hearth Re-sign.log`). The older Hearth Re-sign app is removed by Hearth
  built from `main` after its first check.
- **New Xcode targets** (once): `ruby tool/ios_add_widgets.rb` adds the widget extension and the Shortcuts action.
  `swift tool/ios_icon.swift out.png` draws the 1024 px icon.

## The Mac (stage 2 build 4)

```bash
tool/install_mac_app.sh
```

Builds a release (arm64), installs it as `~/Applications/Hearth.app`, records this checkout for the iPhone re-sign and
opens it. Run it from the main checkout.

- **Signed with no provisioning profile** (Apple Development, team `TEAMID0000`): a free account's Mac profile lasts
  7 days; without one the Mac app never expires. So the Mac's App Group is the team-prefixed
  `TEAMID0000.app.hearth.dashboard` and the token is in the login keychain (`docs/handoff-mac-test.md`).
- **Always running:** a login item with no window and no Dock icon. Opening Hearth (Spotlight, a widget) shows the
  window; closing it hides it again. It syncs every hour, on wake and when the network comes back.
- **Setup:** make a token `hearth-mac` in the dashboard's Settings › Devices and paste its setup code.
- **Widgets:** Water, Plants and Book timer share the iPhone's Swift code (`widgets_shared/`); Today, Streaks,
  Screen time, Steps and Day strip are the Mac's own. Taps queue in the App Group and Hearth sends them within seconds.
- **Screen Time helper:** `mac-helper/` is built into `Hearth.app/Contents/MacOS/screentime-helper` and runs as
  Hearth's launch agent `app.hearth.dashboard.screentime`. Give **Hearth** Full Disk Access.
- **Xcode project:** `ruby tool/mac_configure.rb` (signing, macOS 14, the helper phase) and
  `ruby tool/mac_add_widgets.rb` (the widget extension; also points the iPhone's at `widgets_shared/`).

## The Kavita reader (stage 2 build 5)

The Reading tab is a library: Continue reading, the user's Kavita books (EPUB and PDF) and the paper books with the
timer. Hearth reaches Kavita **only through the dashboard** (`/api/kavita/...`, an allow-list, with the device token);
it never holds a Kavita key.

- **EPUB:** Kavita's own page HTML in a WebView (`assets/reader/reader.html`, `reader.js`, `reader.css`), so positions
  (`bookScrollId`) and highlights use Kavita's XPaths and line up with its web reader. Scrolling by default; Pages,
  three themes, fonts, size, spacing and margins in Aa, kept per device.
- **PDF:** pdfrx.
- **Reading time:** every place goes to Kavita's progress (a heartbeat keeps its session open); Hearth also logs each
  session and sends it to `/api/ingest/reading` through the outbox. The dashboard counts Kavita's sessions and only
  the Hearth minutes they don't cover. Places that couldn't be sent wait (`pending_progress`) and never move Kavita
  backwards unless the user went back on purpose.
- **Offline:** hold a book → Download (pages, pictures, contents or the PDF, under app support `books/`); the book
  being read keeps the next three pages anyway. Settings › Downloads.
- **Highlights:** select text → four colours, Note, Copy; kept in Kavita (queued offline), imported by the dashboard.
- The screen stays on while a book is open (`pd/screen` channel).

## Layout

- `lib/core/` — setup code, config (secure storage), API client with Tailscale → LAN fallback, local database, outbox.
- `lib/collectors/` — Android screen time (`pd/usage` channel) and Health Connect (`pd/health` channel).
- `lib/reader/` — the Kavita reader: the pass-through API, library, EPUB (WebView) and PDF readers, reading log,
  progress queue, downloads, highlights.
- `lib/sync/` — the sync runner and the hourly background job (WorkManager).
- `lib/features/` — setup, permissions, home and sync status screens (mockups:
  `docs/superpowers/specs/2026-11-22-stage2-mockups/build1.html`).
- `android/app/src/main/kotlin/app/hearth/dashboard/` — the two method channels.
- `packages/pd_native/ios/` — the iPhone's `pd/health` (Apple Health) and `pd/app` channels.
- `ios/HearthWidgets/` — the iPhone widgets (WidgetKit); their buttons queue taps in the App Group
  (`lib/widgets/widget_inbox.dart` moves them into the outbox).
- `ios/Runner/LogAppEventIntent.swift` — the Shortcuts "Log app event" action (live app tracking).

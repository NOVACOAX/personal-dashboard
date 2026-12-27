# Hearth: the Personal Dashboard app

One Flutter app for Android, iPhone and Mac. It sets itself up from the QR code in the dashboard's
Settings › Account › Device tokens, then:

- sends screen time (Android usage stats; the Mac's and iPhone's through the Mac helper) and health data (Health
  Connect, Apple Health) to the dashboard every hour and on open;
- shows today at a glance and your habits (water, plants, steps, reading, doom-scrolling, your own), with home-screen
  widgets on all three;
- reads your Kavita books (EPUB and PDF) and times paper books, sending reading time back.

<table>
  <tr>
    <td><img src="../../docs/screenshots/hearth-android-today.png" alt="Today: habits and a glance at the day" width="220"></td>
    <td><img src="../../docs/screenshots/hearth-android-habits.png" alt="Habits: streaks and the week" width="220"></td>
    <td><img src="../../docs/screenshots/hearth-android-reading.png" alt="Reading: Kavita books and paper books with a timer" width="220"></td>
    <td><img src="../../docs/screenshots/hearth-android-sync.png" alt="Sync: what was sent and any problems" width="220"></td>
  </tr>
</table>

<sub>Android emulator, made-up demo data.</sub>

## Setup

The tool scripts use `$FLUTTER`, or `~/develop/flutter/bin/flutter` without it. These local files hold what is specific to
you; neither is committed:

- **`Signing.xcconfig`** (iPhone and Mac): copy `Signing.example.xcconfig` and put your Apple team id in it, and
  a bundle id of your own for the iPhone app (`IOS_BUNDLE_ID`: Apple gives each id to a single account). Every
  Xcode target and the tool scripts read it; the Mac's App Group becomes `<team id>.app.hearth.dashboard`.
- **`android/local.properties`** (Android): `hearth.lanHost=<your server's LAN address>`, the one address Android may
  reach over plain http (everything else must be https, e.g. Tailscale). It can also be passed per build:
  `flutter build apk --android-project-arg=hearth.lanHost=…`.
- **`hearth.local.json`** (optional, all three): copy `hearth.example.json` and put your dashboard's addresses in it
  (the server's `APP_URLS`). Built in, they let a bare device token (`pd_…`) set Hearth up instead of the setup code.
  `tool/ios_resign.sh` and `tool/install_mac_app.sh` pass it; Android builds need
  `--dart-define-from-file=hearth.local.json`.

**Trying it in the Android emulator:** run the dashboard on the Mac with `APP_URLS=http://10.0.2.2:3000` (the
emulator's name for the Mac; bind the server to `127.0.0.1`, not only `::1`), build with
`--android-project-arg=hearth.lanHost=10.0.2.2`, then make a device token and use **Paste instead** on the setup
screen.

## Test

```bash
~/develop/flutter/bin/flutter test
~/develop/flutter/bin/flutter analyze
node --test 'assets/reader/*.test.js'   # reader.js (needs `npm install` in assets/reader once)
```

## Android

```bash
~/develop/flutter/bin/flutter build apk --release --dart-define-from-file=hearth.local.json
~/Library/Android/sdk/platform-tools/adb install -r build/app/outputs/flutter-apk/app-release.apk
```

**Signing:** release builds are signed with the build machine's debug keystore (`~/.android/debug.keystore`). Android only
installs an update over the app when the signature matches, so keep building on the same machine (or copy that keystore to
another one). Building elsewhere means uninstalling first, which loses the app's local state (the sync status and the
health backfill position; the dashboard keeps all data).

## iPhone (free Apple account: re-sign every 7 days)

```bash
tool/ios_resign.sh
```

Builds a release with automatic signing (your team from `Signing.xcconfig`; the bundle ids are its
`IOS_BUNDLE_ID` and `<that id>.widgets`, App Group `group.app.hearth.dashboard`: keep them once installed, a free account
allows only 10 new App IDs a week) and installs it over the app on the iPhone found by `xcrun devicectl`, unlocked and plugged in
or on the same Wi-Fi. It drops a cached profile with under 3 days left, so each run gives 7 more days, checks that the
widgets share the app's App Group, and prints the new end (kept in `~/.config/personal-dashboard/signed-until-hearth`). The app keeps its data and token. From 2 days before, the app's Today screen and the dashboard's
Settings › Account say when it stops.

- **If it lapsed:** iOS won't open Hearth until it's re-signed. Run the script; nothing is lost (the dashboard has the
  data, and the phone keeps its own until it's reinstalled).
- **First install on a phone:** Settings › General › VPN & Device Management › the Apple Development entry ›
  **Trust**, then **Verify App** (online). Trust alone fails with "invalid code signature, inadequate entitlements…".
- **Re-signing from the Mac:** Hearth on the Mac does it (see below): every day at 20:00 (or at the first moment after
  a missed 20:00) it checks, and with 3 days or less left it re-signs. Its Sync screen has "Hearth's iPhone signature" with
  Re-sign now and Show Log (`~/Library/Logs/Hearth Re-sign.log`). The older Hearth Re-sign app is removed by Hearth
  built from `main` after its first check.
- **Chirp Journal too** (optional): put the path of its checkout in `~/.config/personal-dashboard/chirp-repo` and reopen
  Hearth on the Mac. It then re-signs Chirp and its widgets on the same days, with a card of its own. By hand:
  `tool/ios_resign.sh --app chirp`. It builds Chirp's committed `main` in a copy
  (`~/Library/Caches/app.hearth.dashboard.chirp`, about 2 GB, safe to delete), never the checkout's unfinished work.
  After changing Chirp's `native/`, run its `scripts/build_ios_ai.sh` first.
- **New Xcode targets** (once): `ruby tool/ios_add_widgets.rb` adds the widget extension and the Shortcuts action.
  `swift tool/ios_icon.swift out.png` draws the 1024 px icon.

## Mac

```bash
tool/install_mac_app.sh
```

Builds a release (arm64), installs it as `~/Applications/Hearth.app`, records this checkout for the iPhone re-sign and
opens it. Run it from the main checkout.

- **Signed with no provisioning profile** (Apple Development, your team from `Signing.xcconfig`): a free account's
  Mac profile lasts 7 days; without one the Mac app never expires. So the Mac's App Group is the team-prefixed
  `<team id>.app.hearth.dashboard` and the token is in the login keychain.
- **Always running:** a login item with no window and no Dock icon. Opening Hearth (Spotlight, a widget) shows the
  window; closing it hides it again. It syncs every hour, on wake and when the network comes back.
- **Setup:** make a token `hearth-mac` in the dashboard's Settings › Devices and paste its setup code.
- **Widgets:** Water, Plants and Book timer share the iPhone's Swift code (`widgets_shared/`); Today, Streaks,
  Screen time, Steps and Day strip are the Mac's own. Taps queue in the App Group and Hearth sends them within seconds.
- **Screen Time helper:** `mac-helper/` is built into `Hearth.app/Contents/MacOS/screentime-helper` and runs as
  Hearth's launch agent `app.hearth.dashboard.screentime`. Give **Hearth** Full Disk Access.
- **Xcode project:** `ruby tool/mac_configure.rb` (signing, macOS 14, the helper phase) and
  `ruby tool/mac_add_widgets.rb` (the widget extension; also points the iPhone's at `widgets_shared/`).

## The Kavita reader

The Reading tab is a library: Continue reading, your Kavita books (EPUB and PDF) and the paper books with the
timer. Hearth reaches Kavita **only through the dashboard** (`/api/kavita/...`, an allow-list, with the device token);
it never holds a Kavita key.

- **EPUB:** Kavita's own page HTML in a WebView (`assets/reader/reader.html`, `reader.js`, `reader.css`), so positions
  (`bookScrollId`) and highlights use Kavita's XPaths and line up with its web reader. Scrolling by default; Pages,
  three themes, fonts, size, spacing and margins in Aa, kept per device.
- **PDF:** pdfrx.
- **Reading time:** every place goes to Kavita's progress (a heartbeat keeps its session open); Hearth also logs each
  session and sends it to `/api/ingest/reading` through the outbox. The dashboard counts Kavita's sessions and only
  the Hearth minutes they don't cover. Places that couldn't be sent wait (`pending_progress`) and never move Kavita
  backwards unless you went back on purpose.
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
- `lib/features/` — setup, permissions, home and sync status screens.
- `android/app/src/main/kotlin/app/hearth/dashboard/` — the app and its home-screen widgets.
- `packages/pd_native/android/` — the Android `pd/usage`, `pd/health` and `pd/screen` channels.
- `packages/pd_native/ios/` — the iPhone's `pd/health` (Apple Health) and `pd/app` channels.
- `ios/HearthWidgets/` — the iPhone widgets (WidgetKit); their buttons queue taps in the App Group
  (`lib/widgets/widget_inbox.dart` moves them into the outbox).
- `ios/Runner/LogAppEventIntent.swift` — the Shortcuts "Log app event" action (live app tracking).

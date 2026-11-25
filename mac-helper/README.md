# Screen Time helper (Mac)

Sends Screen Time **app usage** to the Personal Dashboard every 10 minutes:

- **this Mac**: from `~/Library/Application Support/Knowledge/knowledgeC.db` (`/app/usage`);
- **the iPhone**: from Biome, which syncs the iPhone's usage to the Mac (`~/Library/Biome/streams/restricted/App.InFocus/remote/<device>/`). It often arrives up to a day late, on Apple's schedule.

Only the device, the app's bundle id and each session's start and end are sent, plus the display names of this Mac's apps. No window titles, web addresses or content are sent. Apple's files are only ever read through private copies.

## Install

**Normally Hearth does it (stage 2 build 4).** Hearth.app carries this helper in `Contents/MacOS/screentime-helper`
and registers it as its own launch agent, `app.hearth.dashboard.screentime` (every 10 minutes, with `--log`), using the
same `helper.env`, token and state. Give **Hearth** Full Disk Access (macOS credits a bundled agent to its app); Hearth's
Sync screen has a "Screen time on this Mac" card with Open Settings. Once Hearth's agent has uploaded once, Hearth
removes the old standalone agent below (`com.personal-dashboard.screentime`) and its binary; `helper.env` and the state
stay.

The standalone install below is for a Mac without Hearth:

```sh
./install.sh
```

Then give the helper **Full Disk Access**: System Settings › Privacy & Security › Full Disk Access › **+**, press ⌘⇧G and paste the path the installer prints (`~/Library/Application Support/PersonalDashboard/screentime-helper`). Then run:

```sh
launchctl kickstart -k gui/$(id -u)/com.personal-dashboard.screentime
```

macOS ties Full Disk Access to the exact binary. Re-running `install.sh` keeps the binary when nothing changed; after a real rebuild, grant access again.

## Check it

```sh
~/Library/Application\ Support/PersonalDashboard/screentime-helper --diagnose   # stores readable? formats, counts (no app names or times)
~/Library/Application\ Support/PersonalDashboard/screentime-helper --dry-run    # sessions per device, uploads nothing
tail ~/Library/Logs/personal-dashboard-screentime.log
```

Exit codes: 0 ok · 1 other error · 2 Full Disk Access missing · 3 upload failed (retried next run; nothing is lost, the stores keep weeks).

Config: `~/.config/personal-dashboard/helper.env` (`DASHBOARD_URL`, `DASHBOARD_FALLBACK_URL`, `DASHBOARD_TOKEN`; mode 600). It sends to the Tailscale HTTPS address (`https://home-server.example.ts.net:10000`) first, so the token is encrypted in transit, and tries the LAN address (`http://192.168.1.10:8790`) only when that can't be reached (Tailscale off). An install from before 2026-11-21 has them the other way round: swap the two lines in `helper.env`. The token is the device token `mac-screentime`, which you can revoke in the dashboard's Settings.

Uninstall: `./uninstall.sh` (add `--all` to also remove its config and state).

## Develop

```sh
swift test
```

## Credit

The SEGB v2 / App.InFocus decoding, start/end pairing and knowledgeC query are adapted from
[tobias-x/screentime-archive](https://github.com/tobias-x/screentime-archive), Copyright (c) 2026 Tobias Franks,
MIT License; see `THIRD_PARTY_LICENSE-screentime-archive.txt`.

# Personal Dashboard

A self-hosted dashboard for your own life data: what you coded, listened to, watched, read and where your screen
time went, on one timeline. It runs on your own server, collects from the services you already use, and keeps the
history there.

![Today: the day's numbers against your 30-day average, and every source on one timeline](docs/screenshots/dashboard-today.png)

<table>
  <tr>
    <td><img src="docs/screenshots/dashboard-timeline.png" alt="Timeline: a day hour by hour, every event in order"></td>
    <td><img src="docs/screenshots/dashboard-coding.png" alt="Coding: hours per project from WakaTime"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/dashboard-music.png" alt="Music: listening per day across Spotify, Jellyfin and YouTube"></td>
    <td></td>
  </tr>
</table>

And **Hearth**, the companion app (Android, iPhone, Mac):

<p>
  <img src="docs/screenshots/hearth-android-today.png" alt="Hearth: Today" width="200">
  <img src="docs/screenshots/hearth-android-habits.png" alt="Hearth: Habits" width="200">
  <img src="docs/screenshots/hearth-android-reading.png" alt="Hearth: Reading" width="200">
</p>

<sub>Screenshots use made-up demo data.</sub>

## What's in it

| Folder | What it is |
|---|---|
| [`dashboard/`](dashboard) | The web app and API (Nuxt 4, Postgres, Drizzle). Pages for Today, Timeline, Coding, Music, Watching, Reading, Workouts, Places, Screen time and Habits. Background jobs pull from each source. |
| [`apps/flutter/`](apps/flutter) | **Hearth**, the companion app for Android, iPhone and Mac: sends screen time, health data and locations, shows today, habits and widgets, and has a Kavita EPUB/PDF reader. |
| [`browser-extension/`](browser-extension) | Chrome extension: time per website and YouTube videos watched. |
| [`mac-helper/`](mac-helper) | Screen Time reader for the Mac (and the iPhone's usage via the Mac). |
| [`deploy/`](deploy) | Docker image and CasaOS app definitions, deploy script, offline map files. |

Sources: Spotify, WakaTime, Jellyfin, Immich, Kavita, Google Calendar, Google Takeout (YouTube), OwnTracks, openGym,
Notion (book tracker), Apple Health / Health Connect, Screen Time, an Android TV over ADB, and the browser extension.

## Running it

The dashboard needs Node 24, pnpm and Postgres 17.

```bash
cd dashboard
pnpm install
DATABASE_URL=postgres://… DASHBOARD_PASSWORD=… NUXT_APP_SECRET=… pnpm dev
pnpm test   # uses an in-memory Postgres (PGlite), no database needed
```

To put it on a server, see [`deploy/README.md`](deploy/README.md). Nothing specific to one home network is committed.
Your addresses, Apple team id and TV go in local, gitignored settings listed there under **Local settings**.

Each source is connected from the dashboard's Settings page. The phone app sets itself up from a QR code shown in
Settings › Account › Device tokens.

## License

[MIT](LICENSE). The bundled reader fonts are under the SIL Open Font License (see `apps/flutter/assets/reader/fonts/`),
and `mac-helper` includes MIT-licensed code credited in its `THIRD_PARTY_LICENSE` file.

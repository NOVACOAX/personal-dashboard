# Dashboard (web app and API)

The server half of Personal Dashboard: a Nuxt 4 app with its API, a Postgres database and background jobs that pull
from each source. The phone app ([`apps/flutter`](../apps/flutter)), the browser extension and the Mac helper send to
its `/api/ingest/*` routes with device tokens.

![Today](../docs/screenshots/dashboard-today.png)

| | |
|---|---|
| ![Timeline](../docs/screenshots/dashboard-timeline.png) | ![Coding](../docs/screenshots/dashboard-coding.png) |

<sub>Made-up demo data.</sub>

## Pages

Today, Timeline (day, week, month), Coding, Music, Watching, Reading, Workouts, Places (offline vector maps), Screen
time, Habits and Settings, where each source is connected and device tokens are made.

## Run it locally

Node 24, pnpm and Postgres 17.

```bash
pnpm install
pnpm tsx scripts/build-data.ts        # once: town names and openGym's exercise list into server/data/
DATABASE_URL=postgres://user:pass@127.0.0.1:5432/dashboard \
DASHBOARD_PASSWORD='a-long-password' \
NUXT_APP_SECRET="$(openssl rand -base64 32)" \
JOBS_DISABLED=1 \
pnpm dev
```

Migrations run on start. Leave out `JOBS_DISABLED` to run the scheduled jobs (they only call sources you've connected).

## Test

```bash
pnpm test        # vitest; each test gets an in-memory Postgres (PGlite), no database needed
pnpm test:pg     # the same against a real Postgres at TEST_DATABASE_URL
```

The Chirp Journal crypto tests read vectors made by the Chirp app's own code. To make them again, or to check that
the app opens what the dashboard seals, run `tests/scripts/chirp_vectors.dart` from the Chirp app checkout (the
commands are at the top of that file).

## Settings

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string. |
| `DASHBOARD_PASSWORD` | yes | The web login, until it's changed in Settings (then the stored hash wins). |
| `NUXT_APP_SECRET` | yes | Seals the login session cookie. |
| `APP_URLS` | for the apps | Addresses the phone and Mac apps try, in order, comma-separated (Tailscale https first, then the LAN). Put in their setup QR code. |
| `TV_ADDRESS`, `TV_NAME` | for the TV | The Android TV's ADB `host:port` (until one is saved in Settings) and its device name as Jellyfin reports it. |
| `JOBS_DISABLED` | no | `1` turns the scheduler off. |
| `IMPORT_DIR` | no | Uploaded exports (Spotify, Takeout, Notion). Default `/data/imports`. |
| `IMAGE_CACHE_DIR`, `ICON_CACHE_DIR` | no | Resized artwork and app icons. Defaults under `/data/cache`. |
| `MAPS_DIR` | no | Offline map files from `deploy/maps/fetch-maps.sh`. Default `/data/maps`. |
| `OPENGYM_DIR` | no | openGym's data folder, read-only. Default `/data/opengym`. |
| `ADB_HOME` | no | Where adb keeps its key for the TV. Default `/data/adb`. |
| `DATA_DIR` | no | The built reference data. Default `server/data`. |

Source credentials (Spotify, Google, Jellyfin, Immich, Kavita, WakaTime and so on) are entered in Settings and kept in the
database, not in the environment. `scripts/oauth-loopback.ts` does the one-time consent for providers that only allow
loopback redirects.

## Layout

- `app/` — pages, components (shadcn-vue on Tailwind 4), charts (ECharts) and maps (MapLibre).
- `server/api/` — the routes. `server/middleware/` decides which need the login and which a device token.
- `server/sources/` — one folder per source: fetching, parsing and its jobs. `server/jobs/` runs them on a schedule.
- `server/events/` — everything lands as events (`source`, `kind`, start, end, `data`); `server/insights/` builds the
  pages' views from them.
- `server/habits/`, `server/books/`, `server/places/`, `server/health/` — the parts with their own tables.
- `server/db/` — the Drizzle schema and migrations (`pnpm db:generate` after a schema change).
- `shared/` — types used by both the app and the server.
- `tests/` — vitest, mirroring `server/` and `app/`; recorded API answers are in `tests/fixtures/`.

Deploying: [`deploy/README.md`](../deploy/README.md).

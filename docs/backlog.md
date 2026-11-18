# Backlog

Known issues to fix later. Each fix comes with a test that fails first.

## Open

| # | Issue | Where | Effect today | Fix idea |
|---|---|---|---|---|
| 16 | The dashboard's read-only mount of openGym's data folder also exposes openGym's own `secret` and `db.json` to the dashboard container. **Won't fix for now:** mounting only the state file would break, because openGym saves by replacing the file, and a single-file mount keeps pointing at the old copy. The mount is read-only, on the same server and owner. | `deploy/casaos/personal-dashboard.yml` | None in practice. | Revisit if openGym gains a state-only export, or use a small sidecar that copies just `state-*.json`. |
| 19 | The current iPhone and the stale second device (`C4682DD7…`) are both called "iPhone" if both are iOS. *(Stage 1c review.)* | `mac-helper/Sources/ScreenTimeCore/Biome.swift` | Two devices with the same name in the data. | Name devices from `DevicePeer.name`/model, or hide devices that haven't synced for 30 days. |
| 20 | The helper sends its token over plain HTTP on the LAN. The Tailscale HTTPS address is only the fallback. *(1c review)* | `mac-helper` `helper.env` | Someone on the home Wi-Fi could read the token in transit. | Make the Tailscale HTTPS address the primary one (the Mac is always on Tailscale). |
| 21 | iPhone app names use the US App Store, so region-only apps stay unnamed. *(1c review)* | `server/sources/screentime/names.ts` | Some apps show bundle ids. | Retry not-found ids with `country=ke`; a Settings field to name apps by hand. |

## Done (2026-11-18)

| # | Was | Fixed in |
|---|---|---|
| 1 | An event ending exactly at midnight also showed on the next day. | `listEvents` window bound |
| 2 | A short song replayed back to back was merged into one play. | `reconcilePlays`: same origin needs an identical end time |
| 3 | Local-file plays had different ids live and in the export. | `normalizeUri` |
| 4 | Upload limit bypassable without Content-Length; big imports could time out. | 411 without a length; imports run in the background with progress in Settings |
| 5 | A Spotify 429 failed the whole library snapshot. | Rate-limited lists are skipped and reported |
| 6 | `job_run` grew without limit. | Daily `job-history-prune` (successes kept 7 days, failures 90) |
| 7 | No test of which API routes need a login. | `isPublicApiPath` + a test walking every route; case-insensitive `/api/` check |
| 8 | `db-password` readable by every user on the server. | Owned by the postgres user (uid 70), mode 600 |
| 9 | CasaOS tile icon only loaded on the LAN. | Icon embedded in the app definition |
| 10 | Saved tracks re-stored daily even when unchanged. | Stored only when the list's hash changes |
| 11 | Immich offset paging could skip photos during a long walk. | Next pass starts from when the previous began; weekly sweep fills in missed photos |
| 12 | A missing refresh token was stored as `"undefined"`. | Previous token kept, or a clear error |
| 13 | `constructor` gave a 500; the Jellyfin account carried over to a new server address. | `Object.hasOwn`; `mergeSourceConfig` drops the account when the address changes |
| 14 | Thumbnail proxy had no timeout; Disconnect failed silently. | 15 s timeout; error message |
| 15 | Calendar events older than 2 days never re-checked; unticked calendars kept their events. | Weekly `calendar-recheck` (90 days) drops calendars no longer ticked |
| 17 | openGym couldn't be disconnected. | `disabled` flag |
| 18 | One bad website visit or screen-time session rejected the whole upload; one failed App Store lookup aborted the run. | Bad items skipped and counted; lookups caught per app, paced 3 s, 15 per run |

# Backlog

Known issues to fix later. Found in the stage 1a final review (2026-11-17) unless noted. None of these blocks use today. Each fix should come with a test that fails first.

| # | Issue | Where | Effect today | Fix idea |
|---|---|---|---|---|
| 1 | An event ending exactly at midnight also lists on the next day. The event list groups plays that cross midnight under the start hour. | `server/events/store.ts` (`listEvents`, `>=`), `app/pages/index.vue` | A coding block clipped at 00:00 appears on both days. | Use `>` for the end bound, or clip display at the day boundary. Decide when the stage 1d timeline is built. |
| 2 | A replay of the same track ending within 90 s of another in one batch is dropped. | `server/sources/spotify/plays.ts` (`reconcilePlays`) | Very short back-to-back replays are undercounted. | Also compare `msPlayed`, or require overlapping play windows rather than near end times. |
| 3 | Local-file plays never match between sources: live uses `spotify:local:…`, history uses `local:name:artist`. | `server/sources/spotify/client.ts`, `importHistory.ts` | Local files you played can appear twice once the history import arrives. | Normalise both to `local:name:artist`. |
| 4 | The 200 MB upload limit relies on `content-length`, so a chunked upload bypasses it. A very large upload can outlast the proxy timeout. | `server/api/imports/spotify.post.ts` | A huge upload may show a 504 while the import still finishes on the server (re-uploading is safe). | Stream-count bytes; run imports as a background job with progress shown in Settings. |
| 5 | A 429 (rate limit) fails the whole daily library snapshot. | `server/sources/spotify/snapshot.ts` | That day's snapshot is skipped; it runs again the next day. | Honour `Retry-After`, then record the step as `rate-limited` and continue. |
| 6 | `job_run` grows by about 525k rows a year (mostly `spotify-live`). | `server/jobs/runner.ts` | Slow database growth (tens of MB a year). | A daily prune: keep failures, keep a week of successes. |
| 7 | No automated test for which `/api` routes need a login (the review found no bypass). | `server/middleware/auth.ts` | None now; guards against future mistakes. | A test that walks every API route without a session and expects 401. |
| 8 | `db-password` on the server is readable by all users (mode 644). | `deploy/init-secrets.sh` | Single-user server, and Postgres isn't exposed. | `chown 70` (the postgres user in the alpine image) plus mode 600. |
| 10 | The daily Spotify library copy re-stores your whole saved-tracks list (~0.9 MB) every day, even when nothing changed. *(Added 2026-11-18.)* | `server/sources/spotify/snapshot.ts` | Roughly 300 MB a year of mostly duplicate data. | Store saved tracks only when the list changed (compare a hash), or store adds and removes as events. |
| 9 | CasaOS tile icon URL uses the LAN IP (`http://192.168.1.10:8790/icon.png`). *(Added 2026-11-18.)* | `deploy/casaos/personal-dashboard.yml` | The icon won't load when CasaOS is opened over Tailscale only. | Consider a Tailscale subnet route, or host the icon somewhere both networks reach. |

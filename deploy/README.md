# Deploying the Personal Dashboard

Server: `ssh home-server` (192.168.1.10). Two CasaOS apps, each with its own tile:

| App | Compose (source of truth) | Port | URL |
|---|---|---|---|
| Personal Dashboard | `deploy/casaos/personal-dashboard.yml` | 8790 | http://dashboard.home (via Nginx Proxy Manager), http://192.168.1.10:8790 |
| openGym | `deploy/casaos/opengym.yml` (pinned v1.4.5) | 8794 | http://opengym.home, http://192.168.1.10:8794 |

Data: `/DATA/AppData/personal-dashboard/{db,imports,config}` and `/DATA/AppData/opengym/data`.
Both apps join the external Docker network `pd-shared`, so the dashboard can reach openGym at `http://api:3000`.

openGym's MCP container (`opengym-mcp`, added 2026-11-21) serves the MCP tools at `http://opengym.home/mcp`, proxied by `opengym-web`. Each request needs a scoped `ogt_` token from openGym's Settings → Integrations → API tokens. Claude Code connects with `claude mcp add --transport http --scope user opengym http://opengym.home/mcp --header "Authorization: Bearer ogt_…"`. It's LAN/tailnet http only, so it can't be added as a claude.ai connector. That needs public https.
Apply compose changes once and wait for them to finish: two `apply` runs at once collided on 2026-11-21 and removed `opengym-api` until a third apply recreated it.

## Local settings

Nothing about a particular home network is committed. Set these yourself:
- `deploy/.env` (gitignored) on the Mac: `HOST=<the server's ssh name>` for `deploy.sh`, and `NTFY_PUBLIC_URL=<ntfy's tailnet HTTPS address>` (e.g. `https://home-server.example.ts.net:10001`), which `deploy.sh` stamps into the app definition.
- In the server's `config/secrets.env`:
  - `APP_URLS`: the addresses the phone apps try, in order, comma-separated (e.g. `https://home-server.example.ts.net:10000,http://192.168.1.10:8790`).
  - `TV_ADDRESS`: the Android TV's ADB address until one is saved in Settings (e.g. `192.168.1.20:5555`).
  - `TV_NAME`: the TV's device name as Jellyfin reports it.
- `apps/flutter/android/local.properties`: `hearth.lanHost=<the server's LAN address>` (the one plain-http address Android allows).
- `apps/flutter/Signing.xcconfig`: your Apple team id (copy `Signing.example.xcconfig`).

## Secrets

Nothing secret is in the compose files. `deploy/init-secrets.sh` runs on the server (deploy.sh calls it) and creates, once:
- `config/db-password`: the Postgres password (read through `POSTGRES_PASSWORD_FILE`);
- `config/secrets.env` (mode 600): `DATABASE_URL`, `DASHBOARD_PASSWORD` (the web login), `NUXT_APP_SECRET`. The app loads it with `node --env-file-if-exists`.

A copy of the first login password is on the Mac at `~/.config/personal-dashboard/login.txt` (mode 600).
Change the password in the dashboard under Settings → Password. Once changed, the stored (hashed) password replaces `DASHBOARD_PASSWORD`.

## First install (done 2026-11-17)

```sh
./deploy/deploy.sh   # rsyncs to ~/personal-dashboard-src, creates pd-shared + secrets, builds personal-dashboard:local
ssh home-server 'casaos-cli app-management install -f ~/personal-dashboard-src/deploy/casaos/personal-dashboard.yml'
ssh home-server 'casaos-cli app-management install -f ~/personal-dashboard-src/deploy/casaos/opengym.yml'
```
`casaos-cli` installs without sudo, and CasaOS accepts the locally built image (`pull_policy: never`).

HTTPS (tailnet only, for the iPhone): `https://home-server.example.ts.net:10000` via `tailscale serve` (see home-server CHANGELOG 2026-11-18).

DNS: `dashboard.home` and `opengym.home` → 192.168.1.10 are Pi-hole local records (`pihole-FTL --config dns.hosts`).
Nginx Proxy Manager (port 80) has a proxy host for each: `dashboard.home → 192.168.1.10:8790`, `opengym.home → 192.168.1.10:8794` (added by the user 2026-11-18).

## ntfy (reminders, stage 3)

Reminders reach the phones through a self-hosted ntfy, the `ntfy` service in the Personal Dashboard app (container `personal-dashboard-ntfy`, `binwiederhier/ntfy`, pinned).
- Port 8791 on the LAN; HTTPS on the tailnet at `https://<server>.ts.net:10001` (`sudo tailscale serve --bg --https=10001 http://127.0.0.1:8791`, run by hand). The dashboard reaches it inside the app as `http://ntfy:80`.
- Data in `/DATA/AppData/personal-dashboard/ntfy/`: users, tokens, and a 12-hour message cache. Attachments off.
- Deny-all, sign-up off. Two users: `dashboard` (write-only on `pd-*`, used through a token) and your own user (read-only on `pd-*`, the phones' login).
- The iPhone is woken through ntfy.sh (`upstream-base-url`). ntfy.sh sees a message id and a hashed topic, never the text; the app then fetches the message from the server over Tailscale.
- Secrets in `config/secrets.env`: `REMINDER_KEY` (signs notification buttons) and `NTFY_URL`, added by `init-secrets.sh`; `NTFY_TOKEN`, added by `deploy/ntfy-setup.sh`. Its tailnet address comes from `NTFY_PUBLIC_URL` in `deploy/.env`: `deploy.sh` stamps it into ntfy's `NTFY_BASE_URL` and the dashboard's `NTFY_PUBLIC_URL` (shown in Settings › Reminders).

Setup, once:
```sh
./deploy/deploy.sh                                   # adds the container
ssh <server> sh ~/personal-dashboard-src/deploy/ntfy-setup.sh   # user dashboard + NTFY_TOKEN
ssh <server> -t docker exec -it personal-dashboard-ntfy ntfy user add <your name>   # your own password
ssh <server> sh ~/personal-dashboard-src/deploy/ntfy-setup.sh   # gives your user read-only
./deploy/deploy.sh                                   # the dashboard picks up NTFY_TOKEN
```
`deploy.sh` waits for ntfy's health and prints a warning (not a failure) if it isn't healthy.

## Map files

The dashboard draws its own maps from files on the server, so no browser ever asks a third party for tiles. They live in `/DATA/AppData/personal-dashboard/maps/` (mounted read-only at `/data/maps`, served by the app under `/maps/`, login required) with a **2 GB** budget:
- `world.pmtiles`: the world at zoom 0-7;
- `kenya.pmtiles`: Kenya (bbox `33.9,-4.7,41.9,5.5`) at zoom 0-15, also the source of "places of interest" near a stay;
- `assets/fonts/` and `assets/sprites/`: map labels and icons.

`deploy/maps/fetch-maps.sh` makes them. It downloads the pinned `go-pmtiles` release binary (checksum verified, aborts on a mismatch), cuts both extracts from the newest Protomaps daily build (`build.protomaps.com`), fetches the fonts and sprites from `protomaps/basemaps-assets` at a pinned commit, builds everything in a temp folder, prints each size, and only moves the files into place if the total is under 2 GB. It runs on the server:

```sh
scp deploy/maps/fetch-maps.sh home-server:/tmp/ && ssh home-server sh /tmp/fetch-maps.sh
```
No container restart is needed. Run it again every few months to refresh the map data (OpenStreetMap changes daily); the app reopens a replaced file on the next request. The Satellite view is the one exception to "no third party": it loads Esri imagery only after the user accepts a notice.

## Updates

```sh
./deploy/deploy.sh
```
It tags the running image as `personal-dashboard:prev`, rebuilds, stamps the new image id into `BUILD_ID` in a copy of the app definition (`~/.cache/personal-dashboard.yml` on the server), and hands that to CasaOS (`casaos-cli app-management apply`). The stamp matters: `apply` only recreates the container when the definition changes, and a new image under the same tag doesn't count (found 2026-11-18, when an update silently kept the old image). The script then waits until the new image is running and fails loudly if it isn't. Migrations run on start.
**Don't** recreate the container with plain `docker compose up`: that replaces CasaOS's labels, and the app drops to "legacy apps" without its icon. (This happened once on 2026-11-17. The fix was `docker rm -f personal-dashboard`, then `casaos-cli app-management install --file …`; data is unaffected.)

Rollback: `ssh home-server 'docker tag personal-dashboard:prev personal-dashboard:local && casaos-cli app-management apply personal-dashboard --file ~/personal-dashboard-src/deploy/casaos/personal-dashboard.yml'`

Compose changes (ports, volumes) go through the same `apply`, so CasaOS's copy always matches this repo.

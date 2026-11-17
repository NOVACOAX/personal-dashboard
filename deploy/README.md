# Deploying the Personal Dashboard

Server: `ssh home-server` (192.168.1.10). Two CasaOS apps, each with its own tile:

| App | Compose (source of truth) | Port | URL |
|---|---|---|---|
| Personal Dashboard | `deploy/casaos/personal-dashboard.yml` | 8790 | http://dashboard.home (via Nginx Proxy Manager), http://192.168.1.10:8790 |
| openGym | `deploy/casaos/opengym.yml` (pinned v1.4.5) | 8794 | http://opengym.home, http://192.168.1.10:8794 |

Data: `/DATA/AppData/personal-dashboard/{db,imports,config}` and `/DATA/AppData/opengym/data`.
Both apps join the external Docker network `pd-shared`, so the dashboard can reach openGym at `http://api:3000`.

## Secrets

Nothing secret is in the compose files. `deploy/init-secrets.sh` runs on the server (deploy.sh calls it) and creates, once:
- `config/db-password`: the Postgres password (read through `POSTGRES_PASSWORD_FILE`);
- `config/secrets.env` (mode 600): `DATABASE_URL`, `DASHBOARD_PASSWORD` (the web login), `NUXT_APP_SECRET`. The app loads it with `node --env-file-if-exists`.

A copy of the login password is on the Mac at `~/.config/personal-dashboard/login.txt` (mode 600).
To change it, edit `DASHBOARD_PASSWORD` in `secrets.env` on the server and run `./deploy/deploy.sh`.

## First install (done 2026-11-17)

```sh
./deploy/deploy.sh   # rsyncs to ~/personal-dashboard-src, creates pd-shared + secrets, builds personal-dashboard:local
ssh home-server 'casaos-cli app-management install -f ~/personal-dashboard-src/deploy/casaos/personal-dashboard.yml'
ssh home-server 'casaos-cli app-management install -f ~/personal-dashboard-src/deploy/casaos/opengym.yml'
```
`casaos-cli` installs without sudo, and CasaOS accepts the locally built image (`pull_policy: never`).

DNS: `dashboard.home` and `opengym.home` → 192.168.1.10 are Pi-hole local records (`pihole-FTL --config dns.hosts`).
Nginx Proxy Manager (port 80) needs a proxy host for each: `dashboard.home → 192.168.1.10:8790`, `opengym.home → 192.168.1.10:8794`.

## Updates

```sh
./deploy/deploy.sh
```
It tags the running image as `personal-dashboard:prev`, rebuilds, and recreates only the `dashboard` container. Migrations run on start.

Rollback: `ssh home-server 'docker tag personal-dashboard:prev personal-dashboard:local && docker compose -p personal-dashboard -f ~/personal-dashboard-src/deploy/casaos/personal-dashboard.yml up -d --no-deps dashboard'`

If you change the compose file itself (ports, volumes), apply it through CasaOS so its copy matches:
`casaos-cli app-management apply` (or edit the app in the CasaOS UI).

#!/bin/sh
# Build the dashboard image on the server and (re)start it through CasaOS. Run from the repo root on the Mac.
# - Updates must go through `casaos-cli … apply`: recreating the container with plain `docker compose`
#   strips CasaOS's labels, and the app drops to "legacy apps" without its icon.
# - `apply` only recreates the container when the app definition changes; a new image under the same
#   tag doesn't count. So each deploy stamps the new image id into BUILD_ID, then checks it's running.
set -eu
# Local settings (gitignored): HOST=<your server's ssh name>. See deploy/README.md.
[ -f deploy/.env ] && . ./deploy/.env
HOST=${HOST:-home-server}
# ntfy's tailnet HTTPS address (e.g. https://home-server.example.ts.net:10001), kept out of the repo.
if [ -z "${NTFY_PUBLIC_URL:-}" ]; then
  echo 'Set NTFY_PUBLIC_URL in deploy/.env (see deploy/README.md)' >&2
  exit 1
fi
SRC='~/personal-dashboard-src'
COMPOSE="$SRC/deploy/casaos/personal-dashboard.yml"

rsync -a --delete --exclude node_modules --exclude .nuxt --exclude .output --exclude .env \
  dashboard deploy "$HOST:$SRC/"

ssh "$HOST" "set -e
  docker network inspect pd-shared >/dev/null 2>&1 || docker network create pd-shared
  sh $SRC/deploy/init-secrets.sh
  if docker image inspect personal-dashboard:local >/dev/null 2>&1; then docker tag personal-dashboard:local personal-dashboard:prev; fi
  cd $SRC/dashboard && docker build -q -t personal-dashboard:local .
  IMG=\$(docker image inspect personal-dashboard:local -f '{{.Id}}')
  STAMPED=\$HOME/.cache/personal-dashboard.yml
  mkdir -p \$HOME/.cache
  sed -e \"s|BUILD_ID: dev|BUILD_ID: \$IMG|\" -e \"s|: ntfy-public-url\$|: $NTFY_PUBLIC_URL|\" $COMPOSE > \$STAMPED
  if ! casaos-cli app-management list apps 2>/dev/null | grep -q '^personal-dashboard '; then
    echo 'Image built. First install: casaos-cli app-management install --file '\$STAMPED' (see deploy/README.md)'
    exit 0
  fi
  casaos-cli app-management apply personal-dashboard --file \$STAMPED
  for i in \$(seq 1 60); do
    [ \"\$(docker inspect -f '{{.Image}}' personal-dashboard 2>/dev/null)\" = \"\$IMG\" ] && [ \"\$(docker inspect -f '{{.State.Status}}' personal-dashboard)\" = running ] && break
    sleep 3
  done
  if [ \"\$(docker inspect -f '{{.Image}}' personal-dashboard)\" != \"\$IMG\" ]; then
    echo 'DEPLOY FAILED: CasaOS did not start the new image' >&2
    exit 1
  fi
  for i in \$(seq 1 40); do curl -sf localhost:8790/api/health >/dev/null && break; sleep 2; done
  echo \"dashboard running \$(echo \$IMG | cut -c8-19)\"
  # ntfy (reminders) is a warning, not a failure: the dashboard is up without it.
  NTFY_OK=
  for i in \$(seq 1 20); do curl -sf localhost:8791/v1/health | grep -q '\"healthy\":true' && NTFY_OK=1 && break; sleep 2; done
  [ -n \"\$NTFY_OK\" ] && echo 'ntfy healthy' || echo 'WARNING: ntfy not healthy'"

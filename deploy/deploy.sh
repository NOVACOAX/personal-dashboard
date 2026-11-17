#!/bin/sh
# Build the dashboard image on the server and (re)start it through CasaOS. Run from the repo root on the Mac.
# Updates must go through `casaos-cli … apply`: recreating the container with plain `docker compose`
# strips CasaOS's labels, and the app drops to "legacy apps" without its icon.
set -eu
HOST=${HOST:-home-server}
SRC='~/personal-dashboard-src'
COMPOSE="$SRC/deploy/casaos/personal-dashboard.yml"

rsync -a --delete --exclude node_modules --exclude .nuxt --exclude .output --exclude .env \
  dashboard deploy "$HOST:$SRC/"

ssh "$HOST" "set -e
  docker network inspect pd-shared >/dev/null 2>&1 || docker network create pd-shared
  sh $SRC/deploy/init-secrets.sh
  if docker image inspect personal-dashboard:local >/dev/null 2>&1; then docker tag personal-dashboard:local personal-dashboard:prev; fi
  cd $SRC/dashboard && docker build -q -t personal-dashboard:local .
  if casaos-cli app-management list apps 2>/dev/null | grep -q '^personal-dashboard '; then
    casaos-cli app-management apply personal-dashboard --file $COMPOSE
    echo 'dashboard update sent to CasaOS'
  else
    echo 'Image built. First install: casaos-cli app-management install --file $COMPOSE (see deploy/README.md)'
  fi"

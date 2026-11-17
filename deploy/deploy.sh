#!/bin/sh
# Build the dashboard image on the server and (re)start it. Run from the repo root on the Mac.
set -eu
HOST=${HOST:-home-server}
SRC='~/personal-dashboard-src'

rsync -a --delete --exclude node_modules --exclude .nuxt --exclude .output --exclude .env \
  dashboard deploy "$HOST:$SRC/"

ssh "$HOST" "set -e
  docker network inspect pd-shared >/dev/null 2>&1 || docker network create pd-shared
  sh $SRC/deploy/init-secrets.sh
  if docker image inspect personal-dashboard:local >/dev/null 2>&1; then docker tag personal-dashboard:local personal-dashboard:prev; fi
  cd $SRC/dashboard && docker build -q -t personal-dashboard:local .
  if docker ps -a --format '{{.Names}}' | grep -qx personal-dashboard; then
    docker compose -p personal-dashboard -f $SRC/deploy/casaos/personal-dashboard.yml up -d --no-deps dashboard
    echo 'dashboard updated'
  else
    echo 'Image built. First install: casaos-cli app-management install -f $SRC/deploy/casaos/personal-dashboard.yml (see deploy/README.md)'
  fi"

#!/bin/sh
# Run ON THE SERVER once, before the first install. Creates the data folders and secrets.
# Never overwrites existing secrets. Prints nothing secret.
set -eu
BASE=/DATA/AppData/personal-dashboard
mkdir -p "$BASE/config" "$BASE/imports" /DATA/AppData/opengym/data
cd "$BASE/config"
if [ ! -f db-password ]; then
  openssl rand -hex 24 > db-password
fi
if [ ! -f secrets.env ]; then
  {
    echo "DATABASE_URL=postgres://dashboard:$(cat db-password)@dashboard-db:5432/dashboard"
    echo "DASHBOARD_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)"
    echo "NUXT_APP_SECRET=$(openssl rand -base64 32)"
  } > secrets.env
  chmod 600 secrets.env
fi
# db-password is read only by the postgres container's own user (uid 70); secrets.env stays ours.
# chown needs root, so it's done from a throwaway container using the already-present postgres image.
if [ "$(stat -c '%u %a' db-password)" != "70 600" ]; then
  docker run --rm --pull never -v "$BASE/config:/c" postgres:17-alpine sh -c 'chown 70:70 /c/db-password && chmod 600 /c/db-password'
fi
echo "secrets ready in $BASE/config"

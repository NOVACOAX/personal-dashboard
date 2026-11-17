#!/bin/sh
# Run ON THE SERVER once, before the first install. Creates the data folders and secrets.
# Never overwrites existing secrets. Prints nothing secret.
set -eu
BASE=/DATA/AppData/personal-dashboard
mkdir -p "$BASE/config" "$BASE/imports" /DATA/AppData/opengym/data
cd "$BASE/config"
if [ ! -f db-password ]; then
  openssl rand -hex 24 > db-password
  chmod 644 db-password   # read by the postgres container user
fi
if [ ! -f secrets.env ]; then
  {
    echo "DATABASE_URL=postgres://dashboard:$(cat db-password)@dashboard-db:5432/dashboard"
    echo "DASHBOARD_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)"
    echo "NUXT_APP_SECRET=$(openssl rand -base64 32)"
  } > secrets.env
  chmod 600 secrets.env
fi
echo "secrets ready in $BASE/config"

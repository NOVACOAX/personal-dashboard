#!/bin/sh
# Run ON THE SERVER after ntfy's first deploy, and again after adding the `hugh` user. Safe to run again.
# - user `dashboard`: write-only on pd-* topics, with a token stored as NTFY_TOKEN in secrets.env;
# - user `hugh` (the phones): read-only on pd-*. Hugh adds this user himself, with his own password.
# Prints nothing secret. After it adds NTFY_TOKEN, redeploy so the dashboard picks it up.
set -eu
C=personal-dashboard-ntfy
SECRETS=/DATA/AppData/personal-dashboard/config/secrets.env
ntfy() { docker exec "$C" ntfy "$@"; }

has_user() { ntfy user list 2>&1 | grep -q "^user $1 "; }

if ! has_user dashboard; then
  NTFY_PASSWORD=$(openssl rand -hex 24) docker exec -e NTFY_PASSWORD "$C" ntfy user add dashboard >/dev/null
  echo "added ntfy user dashboard"
fi
ntfy access dashboard 'pd-*' write-only >/dev/null
echo "dashboard: write-only on pd-*"

if ! grep -q '^NTFY_TOKEN=' "$SECRETS"; then
  TOKEN=$(ntfy token add dashboard 2>&1 | grep -o 'tk_[A-Za-z0-9]*' | head -n1)
  if [ -z "$TOKEN" ]; then
    echo "could not create a token for dashboard" >&2
    exit 1
  fi
  [ -z "$(tail -c1 "$SECRETS")" ] || echo >> "$SECRETS"
  echo "NTFY_TOKEN=$TOKEN" >> "$SECRETS"
  echo "NTFY_TOKEN added to secrets.env (redeploy to pick it up)"
fi

if has_user hugh; then
  ntfy access hugh 'pd-*' read-only >/dev/null
  echo "hugh: read-only on pd-*"
else
  echo "Run: ssh $(hostname) -t docker exec -it personal-dashboard-ntfy ntfy user add hugh   then run this script again."
fi

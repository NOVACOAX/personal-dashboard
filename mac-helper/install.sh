#!/bin/sh
# Install the Screen Time helper for the current user:
#   build → ~/Library/Application Support/PersonalDashboard/screentime-helper (ad-hoc signed)
#   config → ~/.config/personal-dashboard/helper.env (its own device token "mac-screentime")
#   launchd agent com.personal-dashboard.screentime: every 10 minutes + at login
# Re-running is safe. The binary is only replaced when it changed, because macOS ties Full Disk
# Access to the exact binary: a replaced binary needs FDA granted again.
set -eu
cd "$(dirname "$0")"

LABEL=com.personal-dashboard.screentime
DEST_DIR="$HOME/Library/Application Support/PersonalDashboard"
BIN="$DEST_DIR/screentime-helper"
CONF_DIR="$HOME/.config/personal-dashboard"
ENV_FILE="$CONF_DIR/helper.env"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/personal-dashboard-screentime.log"
# Tailscale HTTPS first (the token never crosses the Wi-Fi in clear); the LAN address only when Tailscale is off.
URL=${DASHBOARD_URL:-https://home-server.example.ts.net:10000}
FALLBACK=${DASHBOARD_FALLBACK_URL:-http://192.168.1.10:8790}

echo "Building…"
swift build -c release >/dev/null
mkdir -p "$DEST_DIR" "$CONF_DIR" "$HOME/Library/LaunchAgents"
chmod 700 "$CONF_DIR"

if [ -f "$BIN" ] && cmp -s .build/release/screentime-helper "$BIN.unsigned" 2>/dev/null; then
  echo "Helper unchanged; keeping the installed binary (Full Disk Access stays valid)."
  CHANGED=0
else
  cp .build/release/screentime-helper "$BIN"
  # Sign with an Apple Development certificate when there is one: Full Disk Access then follows the
  # certificate and survives rebuilds. Otherwise ad-hoc (access must be re-granted after each rebuild).
  IDENTITY=$(security find-identity -v -p codesigning 2>/dev/null | awk -F'"' '/Apple Development/ {print $2; exit}')
  codesign --force --sign "${IDENTITY:--}" --identifier "$LABEL" "$BIN"
  # Only after signing worked: this copy is what "unchanged" is checked against next time.
  cp .build/release/screentime-helper "$BIN.unsigned"
  CHANGED=1
fi

if [ ! -f "$ENV_FILE" ]; then
  MAIN_TOKEN_FILE="$CONF_DIR/device-token"
  [ -f "$MAIN_TOKEN_FILE" ] || { echo "Missing $MAIN_TOKEN_FILE: create a device token in the dashboard's Settings first." >&2; exit 1; }
  echo "Creating a device token 'mac-screentime'…"
  TOKEN=$(curl -sf -X POST -H "Authorization: Bearer $(cat "$MAIN_TOKEN_FILE")" -H 'content-type: application/json' \
    -d '{"name":"mac-screentime"}' "$URL/api/tokens" | /usr/bin/python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
  umask 077
  printf 'DASHBOARD_URL=%s\nDASHBOARD_FALLBACK_URL=%s\nDASHBOARD_TOKEN=%s\n' "$URL" "$FALLBACK" "$TOKEN" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$BIN</string></array>
  <key>StartInterval</key><integer>600</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
# Right after a bootout, bootstrap can briefly fail ("Input/output error"); retry a few times.
for i in 1 2 3 4 5; do
  launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null && break
  [ "$i" = 5 ] && { echo "launchctl bootstrap failed" >&2; exit 1; }
  sleep 1
done

echo "Installed. Runs every 10 minutes and at login; log: $LOG"
if [ "$CHANGED" = 1 ]; then
  cat <<EOF

ONE MORE STEP (needed when the helper was rebuilt and isn't signed with an Apple Development certificate,
or the first time it is):
  System Settings › Privacy & Security › Full Disk Access › +  →  press ⌘⇧G and paste:
    $BIN
  Then run:  launchctl kickstart -k gui/$(id -u)/$LABEL
EOF
fi

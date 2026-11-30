#!/bin/sh
# Re-sign Hearth on the iPhone. The user's free Apple account signs the app for 7 days; after that iOS won't open it
# until it's installed again from this Mac. Installing over the app keeps its data and its token.
#
#   apps/flutter/tool/ios_resign.sh          rebuild with a fresh profile and install on the iPhone
#   apps/flutter/tool/ios_resign.sh --check  only say how long the installed build has left (for the reminder)
#   apps/flutter/tool/ios_resign.sh --force  make a fresh 7-day profile even with more than 3 days left
#
# The iPhone must be unlocked and plugged in, or on the same Wi-Fi. Refuses when no iPhone is reachable.
set -eu
cd "$(dirname "$0")/.."
FLUTTER=${FLUTTER:-$HOME/develop/flutter/bin/flutter}
PROFILES="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
APP=build/ios/iphoneos/Runner.app
TEAM=$(sed -n 's/^DEVELOPMENT_TEAM *= *\([A-Z0-9]*\).*/\1/p' Signing.xcconfig 2>/dev/null || true)
[ -n "$TEAM" ] || { echo "Set DEVELOPMENT_TEAM in apps/flutter/Signing.xcconfig first." >&2; exit 1; }
IDS="$TEAM.app.hearth.dashboard $TEAM.app.hearth.dashboard.widgets"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Seconds until a profile (or the built app's embedded one) runs out.
left() {
  security cms -D -i "$1" 2>/dev/null > "$TMP/p.plist" || return 1
  python3 -I -c 'import plistlib,sys,datetime
p=plistlib.load(open(sys.argv[1],"rb"))
print(int((p["ExpirationDate"].replace(tzinfo=datetime.timezone.utc)-datetime.datetime.now(datetime.timezone.utc)).total_seconds()))' "$TMP/p.plist"
}
app_id() {
  security cms -D -i "$1" 2>/dev/null > "$TMP/a.plist" || return 1
  plutil -extract Entitlements.application-identifier raw -o - "$TMP/a.plist"
}

if [ "${1:-}" = "--check" ]; then
  # The newest profile Xcode made for the app is the one on the phone.
  best=-1
  for f in "$PROFILES"/*.mobileprovision; do
    [ -f "$f" ] && [ "$(app_id "$f")" = "$TEAM.app.hearth.dashboard" ] || continue
    s=$(left "$f"); [ "$s" -gt "$best" ] && best=$s
  done
  echo "$best"
  exit 0
fi

xcrun devicectl list devices --json-output "$TMP/devices.json" >/dev/null 2>&1 || true
DEVICE=$(python3 -I -c 'import json,sys
d=json.load(open(sys.argv[1]))
for x in d.get("result",{}).get("devices",[]):
  hw=x.get("hardwareProperties",{}); cp=x.get("connectionProperties",{})
  if hw.get("deviceType")=="iPhone" and hw.get("reality")=="physical" and cp.get("transportType"):
    print(hw.get("udid","")); break' "$TMP/devices.json" 2>/dev/null || true)
if [ -z "$DEVICE" ]; then
  echo "No iPhone reachable: unlock it and plug it in, or join the Mac's Wi-Fi, then run this again." >&2
  exit 1
fi

# A profile with under 3 days left would be reused: remove it so Xcode makes a fresh 7-day one.
KEEP=259200
[ "${1:-}" = "--force" ] && KEEP=999999999
for f in "$PROFILES"/*.mobileprovision; do
  [ -f "$f" ] || continue
  id=$(app_id "$f" || true)
  case " $IDS " in *" $id "*) [ "$(left "$f")" -lt "$KEEP" ] && rm -f "$f" && echo "Removed the old profile for $id" ;; esac
done

# hearth.local.json (gitignored): the dashboard's addresses, so a bare token can set Hearth up.
DEFINES=""; [ -f hearth.local.json ] && DEFINES="--dart-define-from-file=hearth.local.json"
"$FLUTTER" build ios --release $DEFINES
xcrun devicectl device install app --device "$DEVICE" "$APP"
security cms -D -i "$APP/embedded.mobileprovision" > "$TMP/e.plist"
echo "Hearth re-signed. It works until $(plutil -extract ExpirationDate raw -o - "$TMP/e.plist") (UTC)."

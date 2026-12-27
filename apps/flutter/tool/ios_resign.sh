#!/bin/sh
# Re-sign Hearth, or Chirp Journal, on the iPhone. The user's free Apple account signs an app for 7 days; after that
# iOS won't open it until it's installed again from this Mac. Installing over the app keeps its data and its token.
#
#   apps/flutter/tool/ios_resign.sh          rebuild with a fresh profile and install on the iPhone
#   apps/flutter/tool/ios_resign.sh --check  only say how long the installed app has left (for the reminder)
#   apps/flutter/tool/ios_resign.sh --force  make a fresh 7-day profile even with more than 3 days left
#   … --app chirp [--check|--force]          the same for Chirp Journal, from the checkout whose path is in
#                                            ~/.config/personal-dashboard/chirp-repo
#
# The iPhone must be unlocked and plugged in, or on the same Wi-Fi. Refuses when no iPhone is reachable.
set -eu
cd "$(dirname "$0")/.."
FLUTTER=${FLUTTER:-$HOME/develop/flutter/bin/flutter}
PROFILES="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
CONFIG="$HOME/.config/personal-dashboard"
APP=build/ios/iphoneos/Runner.app

WHICH=hearth
if [ "${1:-}" = "--app" ]; then WHICH=${2:-}; shift 2; fi
case "$WHICH" in
  hearth)
    NAME=Hearth
    TEAM=$(sed -n 's/^DEVELOPMENT_TEAM *= *\([A-Z0-9]*\).*/\1/p' Signing.xcconfig 2>/dev/null || true)
    [ -n "$TEAM" ] || { echo "Set DEVELOPMENT_TEAM in apps/flutter/Signing.xcconfig first." >&2; exit 1; }
    # Your own id for the iPhone app: Apple gives each one to a single account.
    ID=$(sed -n 's/^IOS_BUNDLE_ID *= *\([A-Za-z0-9.-]*\).*/\1/p' Signing.xcconfig)
    ID=${ID:-app.hearth.dashboard}
    IDS="$TEAM.$ID $TEAM.$ID.widgets"
    ;;
  chirp)
    NAME=Chirp
    SRC=$(cat "$CONFIG/chirp-repo" 2>/dev/null || true)
    [ -n "$SRC" ] && [ -d "$SRC/ios" ] || { echo "Put the path of the Chirp checkout in $CONFIG/chirp-repo first." >&2; exit 1; }
    TEAM=$(sed -n 's/.*DEVELOPMENT_TEAM = \([A-Z0-9]*\);.*/\1/p' "$SRC/ios/Runner.xcodeproj/project.pbxproj" | head -1)
    IDS="$TEAM.com.magpiethebrand.journal $TEAM.com.magpiethebrand.journal.ChirpWidgets"
    ;;
  *) echo "Unknown app: $WHICH (hearth or chirp)" >&2; exit 1 ;;
esac
# When the installed app's signature ends (epoch seconds), written after each install.
SIGNED="$CONFIG/signed-until-$WHICH"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# When a profile (or the built app's embedded one) runs out, in epoch seconds.
ends() {
  security cms -D -i "$1" 2>/dev/null > "$TMP/p.plist" || return 1
  python3 -I -c 'import plistlib,sys,datetime
p=plistlib.load(open(sys.argv[1],"rb"))
print(int(p["ExpirationDate"].replace(tzinfo=datetime.timezone.utc).timestamp()))' "$TMP/p.plist"
}
left() { e=$(ends "$1") && echo $((e - $(date +%s))); }
app_id() {
  security cms -D -i "$1" 2>/dev/null > "$TMP/a.plist" || return 1
  plutil -extract Entitlements.application-identifier raw -o - "$TMP/a.plist"
}
# The App Group an app or extension is signed with: how the app and its widgets share data.
group() {
  codesign -d --entitlements - --xml "$1" 2>/dev/null > "$TMP/g.plist" || return 0
  plutil -extract 'com\.apple\.security\.application-groups.0' raw -o - "$TMP/g.plist" 2>/dev/null || true
}

if [ "${1:-}" = "--check" ]; then
  # What was last installed counts: a build that never reached the iPhone also makes newer profiles.
  if [ -s "$SIGNED" ]; then echo $(($(cat "$SIGNED") - $(date +%s))); exit 0; fi
  # Never installed by this script: the newest profile Xcode made for the app is the one on the phone.
  best=-1
  for f in "$PROFILES"/*.mobileprovision; do
    [ -f "$f" ] && [ "$(app_id "$f")" = "${IDS%% *}" ] || continue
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

if [ "$WHICH" = chirp ]; then
  # Chirp is built from a copy of its committed main branch, never from the checkout itself: work in progress there
  # can't reach the iPhone or break the re-sign. The copy can be deleted any time; the next run makes it again.
  COPY="$HOME/Library/Caches/app.hearth.dashboard.chirp"
  [ -d "$COPY/.git" ] || { rm -rf "$COPY"; git clone --quiet --no-checkout "$SRC" "$COPY"; }
  git -C "$COPY" fetch --quiet "$SRC" main
  git -C "$COPY" checkout --quiet --force --detach FETCH_HEAD
  # Not in git: the Firebase settings, and the AI library from Chirp's scripts/build_ios_ai.sh.
  for f in ios/Runner/GoogleService-Info.plist ios/Frameworks/ChirpAI.xcframework; do
    [ -e "$SRC/$f" ] || { echo "Chirp's $f is missing in $SRC: see its CONTRIBUTING.md." >&2; exit 1; }
    rm -rf "${COPY:?}/$f"
    mkdir -p "$(dirname "$COPY/$f")"
    ditto "$SRC/$f" "$COPY/$f"
  done
  # The first build starts from the checkout's CocoaPods: downloading them again takes the better part of an hour.
  [ -d "$COPY/ios/Pods/Pods.xcodeproj" ] || [ ! -d "$SRC/ios/Pods" ] || { rm -rf "$COPY/ios/Pods"; ditto "$SRC/ios/Pods" "$COPY/ios/Pods"; }
  cd "$COPY"
  echo "Building Chirp from main at $(git log -1 --format='%h %s')"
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
DEFINES=""; [ "$WHICH" = hearth ] && [ -f hearth.local.json ] && DEFINES="--dart-define-from-file=hearth.local.json"
"$FLUTTER" build ios --release $DEFINES

# The widgets are an app of their own inside this one: they need their own signature, and the same App Group to see
# the app's data. The app works until the first of the two signatures ends.
UNTIL=$(ends "$APP/embedded.mobileprovision")
WIDGETS=0
for x in "$APP"/PlugIns/*.appex; do
  [ -d "$x" ] || continue
  g=$(group "$x")
  if [ -z "$g" ] || [ "$g" != "$(group "$APP")" ]; then
    echo "$NAME's $(basename "$x") isn't signed for the app's App Group, so its widgets would stay empty. Nothing was installed." >&2
    exit 1
  fi
  e=$(ends "$x/embedded.mobileprovision")
  [ "$e" -lt "$UNTIL" ] && UNTIL=$e
  WIDGETS=$((WIDGETS + 1))
done
[ "$WIDGETS" -gt 0 ] || { echo "$NAME was built without its widgets. Nothing was installed." >&2; exit 1; }

xcrun devicectl device install app --device "$DEVICE" "$APP"
mkdir -p "$CONFIG"
echo "$UNTIL" > "$SIGNED"
echo "$NAME re-signed. It works until $(date -u -r "$UNTIL" +%Y-%m-%dT%H:%M:%SZ) (UTC)."

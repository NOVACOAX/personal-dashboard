#!/bin/sh
# Builds Hearth for the Mac (release) and installs it as ~/Applications/Hearth.app, then opens it. Hearth then runs
# at login with no window, keeps the Screen Time helper's agent, and re-signs the iPhone app.
#
# It records this checkout in ~/.config/personal-dashboard/hearth-repo: the iPhone re-sign builds from it. Run it
# from the main checkout: only a Hearth built from main re-signs by itself and replaces Hearth Re-sign.
set -eu
cd "$(dirname "$0")/.."
FLUTTER=${FLUTTER:-$HOME/develop/flutter/bin/flutter}
# HEARTH_REPO: the checkout to record instead of this one (a branch build that should keep re-signing from main).
REPO=${HEARTH_REPO:-$(cd ../.. && pwd)}
DEST="$HOME/Applications/Hearth.app"
NEW=build/macos/Build/Products/Release/Hearth.app

# hearth.local.json (gitignored): the dashboard's addresses, so a bare token can set Hearth up.
DEFINES=""; [ -f hearth.local.json ] && DEFINES="--dart-define-from-file=hearth.local.json"
"$FLUTTER" build macos --release $DEFINES

# Quit the running Hearth (it asks the engine first; give it a moment).
osascript -e 'tell application id "app.hearth.dashboard" to quit' >/dev/null 2>&1 || true
for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "Hearth.app/Contents/MacOS/Hearth$" >/dev/null || break; sleep 1; done
pkill -f "Hearth.app/Contents/MacOS/Hearth$" 2>/dev/null || true

# Every other copy that may own the login item and the helper's agent hands them over, so the new copy registers its
# own: the installed one and the builds in every worktree of this repository (a worktree deleted later would
# otherwise take the Screen Time agent with it). A copy too old to know the flag is stopped after 10 seconds.
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
unregister() {
  [ -x "$1/Contents/MacOS/Hearth" ] || return 0
  "$1/Contents/MacOS/Hearth" --unregister-services >/dev/null 2>&1 &
  pid=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  kill "$pid" 2>/dev/null || true
  # Also out of Launch Services, so opening Hearth (or a widget) can't start a build copy instead of the installed one.
  [ "$1" = "$DEST" ] || "$LSREGISTER" -u "$1" >/dev/null 2>&1 || true
}
unregister "$DEST"
git -C "$REPO" worktree list --porcelain | sed -n 's/^worktree //p' | while IFS= read -r wt; do
  for kind in Debug Release Profile; do unregister "$wt/apps/flutter/build/macos/Build/Products/$kind/Hearth.app"; done
done

mkdir -p "$HOME/Applications" "$HOME/.config/personal-dashboard"
rm -rf "$DEST"
ditto "$NEW" "$DEST"
printf '%s\n' "$REPO" > "$HOME/.config/personal-dashboard/hearth-repo"
"$LSREGISTER" -f "$DEST" >/dev/null 2>&1 || true
open "$DEST"
echo "Hearth installed in $DEST (re-signs the iPhone from $REPO)."

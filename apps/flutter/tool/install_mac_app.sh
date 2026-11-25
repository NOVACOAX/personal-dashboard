#!/bin/sh
# Builds Hearth for the Mac (release) and installs it as ~/Applications/Hearth.app, then opens it. Hearth then runs
# at login with no window, keeps the Screen Time helper's agent, and re-signs the iPhone app.
#
# It records this checkout in ~/.config/personal-dashboard/hearth-repo: the iPhone re-sign builds from it. Run it
# from the main checkout: only a Hearth built from main re-signs by itself and replaces Hearth Re-sign.
set -eu
cd "$(dirname "$0")/.."
FLUTTER=${FLUTTER:-$HOME/develop/flutter/bin/flutter}
REPO=$(cd ../.. && pwd)
DEST="$HOME/Applications/Hearth.app"
NEW=build/macos/Build/Products/Release/Hearth.app

"$FLUTTER" build macos --release

# Quit the running Hearth (it asks the engine first; give it a moment).
osascript -e 'tell application id "app.hearth.dashboard" to quit' >/dev/null 2>&1 || true
for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "Hearth.app/Contents/MacOS/Hearth$" >/dev/null || break; sleep 1; done
pkill -f "Hearth.app/Contents/MacOS/Hearth$" 2>/dev/null || true

# The copies that may own the login item and the helper's agent hand them over (the new copy registers its own).
for OLD in "$DEST" "$PWD/build/macos/Build/Products/Debug/Hearth.app"; do
  [ -x "$OLD/Contents/MacOS/Hearth" ] && "$OLD/Contents/MacOS/Hearth" --unregister-services >/dev/null 2>&1 || true
done

mkdir -p "$HOME/Applications" "$HOME/.config/personal-dashboard"
rm -rf "$DEST"
ditto "$NEW" "$DEST"
printf '%s\n' "$REPO" > "$HOME/.config/personal-dashboard/hearth-repo"
open "$DEST"
echo "Hearth installed in $DEST (re-signs the iPhone from $REPO)."

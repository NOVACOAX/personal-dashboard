#!/bin/sh
# Builds ~/Applications/Hearth Re-sign.app (with Hearth's icon) from this checkout and loads its daily launchd job
# (app.hearth.hearth-resign, 20:00). System Settings › General › Login Items lists it as "Hearth Re-sign".
# Run it again from the checkout that should build the iPhone app (after a merge: the main checkout).
set -eu
TOOL="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$TOOL/../../.." && pwd)"
APP="$HOME/Applications/Hearth Re-sign.app"
AGENT="$HOME/Library/LaunchAgents/app.hearth.hearth-resign.plist"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
sed "s#__REPO__#$REPO#" "$TOOL/hearth_resign_app.sh" > "$APP/Contents/MacOS/hearth-resign"
chmod +x "$APP/Contents/MacOS/hearth-resign"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleName</key><string>Hearth Re-sign</string>
	<key>CFBundleDisplayName</key><string>Hearth Re-sign</string>
	<key>CFBundleIdentifier</key><string>app.hearth.hearth-resign</string>
	<key>CFBundleExecutable</key><string>hearth-resign</string>
	<key>CFBundleIconFile</key><string>AppIcon</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>CFBundleShortVersionString</key><string>1.0</string>
	<key>LSUIElement</key><true/>
</dict>
</plist>
PLIST

# Hearth's icon, at the sizes macOS wants.
swift "$TOOL/ios_icon.swift" "$TMP/icon.png" >/dev/null
mkdir "$TMP/AppIcon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$TMP/icon.png" --out "$TMP/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$TMP/icon.png" --out "$TMP/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$TMP/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"
codesign --force --sign - "$APP" >/dev/null 2>&1 || true

cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key><string>app.hearth.hearth-resign</string>
	<key>AssociatedBundleIdentifiers</key><string>app.hearth.hearth-resign</string>
	<key>ProgramArguments</key>
	<array>
		<string>$APP/Contents/MacOS/hearth-resign</string>
		<string>--daily</string>
	</array>
	<key>StartCalendarInterval</key>
	<dict><key>Hour</key><integer>20</integer><key>Minute</key><integer>0</integer></dict>
	<key>RunAtLoad</key><false/>
</dict>
</plist>
PLIST
launchctl bootout "gui/$(id -u)/app.hearth.hearth-resign" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$AGENT"
echo "Installed $APP (re-signs from $REPO) and its daily 20:00 job."

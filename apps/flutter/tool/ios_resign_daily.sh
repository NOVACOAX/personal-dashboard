#!/bin/sh
# Run daily at 20:00 by the launchd agent app.hearth.hearth-resign.plist. With 3 days or less left on Hearth's
# iPhone profile it re-signs (tool/ios_resign.sh); if that can't happen (the iPhone isn't reachable, Xcode can't
# sign), it shows a macOS notification so the user can do it by hand. Logs to ~/Library/Logs/hearth-resign.log.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
LOG="$HOME/Library/Logs/hearth-resign.log"
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:$HOME/.rbenv/shims:$PATH"
exec >>"$LOG" 2>&1
echo "--- $(date)"
LEFT=$("$DIR/ios_resign.sh" --check)
echo "seconds left: $LEFT"
[ "$LEFT" -gt 259200 ] && exit 0
if "$DIR/ios_resign.sh"; then
  osascript -e 'display notification "Hearth was re-signed on the iPhone for 7 more days." with title "Hearth"'
else
  DAYS=$(( LEFT / 86400 ))
  osascript -e "display notification \"Hearth on the iPhone stops working in $DAYS days. Plug the iPhone in (or join the Wi-Fi) and run apps/flutter/tool/ios_resign.sh.\" with title \"Hearth needs re-signing\""
fi

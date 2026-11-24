#!/bin/sh
# "Hearth Re-sign": the executable of the small Mac app that keeps Hearth working on the iPhone (the free Apple
# account signs it for 7 days). tool/install_mac_resign_app.sh copies this into ~/Applications/Hearth Re-sign.app,
# with REPO set to the checkout that builds the iPhone app.
#
#   --daily  (launchd, 20:00) re-sign only when 3 days or less are left
#   (none)   (double-clicked) re-sign now
#
# A failure shows a dialog with Retry and Show Log. Everything goes to ~/Library/Logs/Hearth Re-sign.log (Console).
REPO="__REPO__"
TOOL="$REPO/apps/flutter/tool"
LOG="$HOME/Library/Logs/Hearth Re-sign.log"
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:$HOME/.rbenv/shims:$PATH"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >>"$LOG"; }
notify() { osascript - "$1" >/dev/null 2>&1 <<'AS'
on run argv
  display notification (item 1 of argv) with title "Hearth Re-sign"
end run
AS
}
# Asks what to do after a failure; prints Retry, Show Log or Later.
ask() { osascript - "$1" 2>/dev/null <<'AS'
on run argv
  set msg to "Hearth couldn't be re-signed on the iPhone." & return & return & (item 1 of argv) & return & return & "Unlock the iPhone and plug it into the Mac, or put both on the same Wi-Fi, then Retry."
  try
    return button returned of (display dialog msg with title "Hearth Re-sign" buttons {"Show Log", "Later", "Retry"} default button "Retry" with icon caution)
  on error
    return "Later"
  end try
end run
AS
}

ARG=""
if [ "${1:-}" = "--daily" ]; then
  LEFT=$("$TOOL/ios_resign.sh" --check 2>>"$LOG")
  log "daily check: $(( ${LEFT:-0} / 3600 )) hours left on the iPhone's profile"
  [ "${LEFT:-0}" -gt 259200 ] && exit 0
else
  # Double-clicked: always a fresh 7 days.
  ARG="--force"
  notify "Re-signing Hearth on the iPhone…"
fi

while :; do
  log "re-signing Hearth ${ARG:-(due)}"
  if "$TOOL/ios_resign.sh" $ARG >>"$LOG" 2>&1; then
    UNTIL=$(grep "works until" "$LOG" | tail -1 | sed 's/.*works until //')
    log "done"
    notify "Hearth works on the iPhone until $UNTIL."
    exit 0
  fi
  REASON=$(grep -v '^[[:space:]]*$' "$LOG" | tail -1)
  log "failed"
  while :; do
    case "$(ask "$REASON")" in
      Retry) continue 2 ;;
      "Show Log") open -a Console "$LOG" ;;
      *) exit 1 ;;
    esac
  done
done

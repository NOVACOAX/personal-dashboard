#!/bin/sh
# Remove the Screen Time helper's launchd agent and binary. Keeps helper.env (its token) unless --all.
# Revoke the "mac-screentime" device token in the dashboard's Settings if you won't reinstall.
set -eu
LABEL=com.personal-dashboard.screentime
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -f "$HOME/Library/Application Support/PersonalDashboard/screentime-helper" "$HOME/Library/Application Support/PersonalDashboard/screentime-helper.unsigned"
[ "${1:-}" = "--all" ] && rm -f "$HOME/.config/personal-dashboard/helper.env" "$HOME/Library/Application Support/PersonalDashboard/screentime-state.json"
echo "Removed. (Also remove it from Full Disk Access in System Settings.)"

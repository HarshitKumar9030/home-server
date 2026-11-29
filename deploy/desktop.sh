#!/usr/bin/env bash
# Make XFCE behave as a server desktop, with or without LightDM on the laptop's own screen.
#
#   ./deploy/desktop.sh            auto: keep LightDM if it's installed, otherwise headless
#   ./deploy/desktop.sh local      keep LightDM and the laptop screen; remote sessions still work alongside it
#   ./deploy/desktop.sh headless   no login screen on the laptop (saves ~300 MB RAM); desktop via the dashboard/RDP only
#
# Fixes applied in every mode:
#  - XFCE sessions get their own D-Bus, so RDP/VNC work even while you're logged in on the laptop (no black screen)
#  - no "Authentication required" pop-ups for colour profiles or package refresh in remote sessions
#  - light-locker removed (it blanks remote sessions); xfce4-screensaver kept but never locks a remote one
set -euo pipefail
mode="${1:-auto}"
USER_NAME="$(id -un)"

if [ "$mode" = auto ]; then
  if systemctl list-unit-files lightdm.service >/dev/null 2>&1 && systemctl is-enabled lightdm >/dev/null 2>&1; then mode=local; else mode=headless; fi
  echo "==> Desktop mode: $mode"
fi

sudo apt-get install -y xfce4 xfce4-goodies dbus-x11 >/dev/null

# One session script for xrdp, VNC and the dashboard's Desktop tab.
SESSION='#!/bin/sh
# Remote sessions get a private D-Bus, so they never collide with a LightDM session on the laptop.
unset SESSION_MANAGER
unset DBUS_SESSION_BUS_ADDRESS
export XDG_SESSION_TYPE=x11 XDG_CURRENT_DESKTOP=XFCE XDG_SESSION_DESKTOP=xfce
exec dbus-launch --exit-with-session startxfce4'
mkdir -p "$HOME/.vnc"
printf '%s\n' "$SESSION" > "$HOME/.xsession"
printf '%s\n' "$SESSION" > "$HOME/.vnc/xstartup"
chmod +x "$HOME/.xsession" "$HOME/.vnc/xstartup"

# xrdp needs to read its TLS key.
getent group ssl-cert >/dev/null && sudo adduser xrdp ssl-cert >/dev/null 2>&1 || true

# Silence polkit prompts that only appear in remote sessions (both the old .pkla and new JS rule formats).
sudo mkdir -p /etc/polkit-1/localauthority/50-local.d /etc/polkit-1/rules.d
sudo tee /etc/polkit-1/localauthority/50-local.d/45-home-server-remote.pkla >/dev/null <<'EOF'
[Allow colord for all users]
Identity=unix-user:*
Action=org.freedesktop.color-manager.create-device;org.freedesktop.color-manager.create-profile;org.freedesktop.color-manager.delete-device;org.freedesktop.color-manager.delete-profile;org.freedesktop.color-manager.modify-device;org.freedesktop.color-manager.modify-profile
ResultAny=yes
ResultInactive=yes
ResultActive=yes

[Allow package list refresh]
Identity=unix-user:*
Action=org.freedesktop.packagekit.system-sources-refresh
ResultAny=yes
ResultInactive=yes
ResultActive=yes
EOF
sudo tee /etc/polkit-1/rules.d/45-home-server-remote.rules >/dev/null <<'EOF'
polkit.addRule(function (action, subject) {
  if (action.id.indexOf("org.freedesktop.color-manager.") === 0 ||
      action.id === "org.freedesktop.packagekit.system-sources-refresh") {
    return polkit.Result.YES;
  }
});
EOF

# light-locker blanks xrdp/VNC sessions; the dashboard login already protects remote access.
sudo apt-get remove -y light-locker >/dev/null 2>&1 || true

case "$mode" in
  local)
    # Keep the laptop's login screen, but never auto-login: the server shouldn't sit unlocked on a shelf.
    sudo systemctl set-default graphical.target >/dev/null
    sudo systemctl enable lightdm >/dev/null 2>&1 || true
    if [ -f /etc/lightdm/lightdm.conf ]; then sudo sed -i 's/^\s*autologin-user=.*/# autologin-user= (disabled by home-server)/' /etc/lightdm/lightdm.conf; fi
    echo "LightDM stays on the laptop screen. Remote desktops run as separate sessions alongside it."
    ;;
  headless)
    sudo systemctl set-default multi-user.target >/dev/null
    systemctl list-unit-files lightdm.service >/dev/null 2>&1 && sudo systemctl disable lightdm >/dev/null 2>&1 || true
    echo "Headless: no login screen on the laptop after the next reboot. Use the Desktop tab or RDP."
    echo "Change your mind any time: ./deploy/desktop.sh local"
    ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac

sudo systemctl restart xrdp 2>/dev/null || true
sudo systemctl restart home-server-vnc 2>/dev/null || true
echo "Desktop ready."

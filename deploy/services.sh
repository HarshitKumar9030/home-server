#!/usr/bin/env bash
# Install or refresh the system-level units without rebuilding or touching app data.
# Run as the same regular user that installed Home Server.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$(id -un)"
USER_UID="$(id -u)"
if [ "$USER_UID" -eq 0 ] || [ ! -f "$ROOT/server/.env" ] || [ ! -x "$ROOT/server/target/release/home-server" ]; then
  echo "Run as the Home Server user after installing and building the server." >&2
  exit 1
fi

sudo loginctl enable-linger "$USER_NAME"
sudo tee /etc/systemd/system/home-server.service >/dev/null <<UNIT
[Unit]
Description=Home Server dashboard
Wants=network-online.target user@$USER_UID.service
After=network-online.target user@$USER_UID.service

[Service]
Type=simple
User=$USER_NAME
WorkingDirectory="$ROOT/server"
EnvironmentFile="$ROOT/server/.env"
Environment="SHELL=/bin/bash" "HOME=$HOME" "XDG_RUNTIME_DIR=/run/user/$USER_UID" "DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$USER_UID/bus"
ExecStart="$ROOT/server/target/release/home-server"
Restart=on-failure
SuccessExitStatus=75
RestartForceExitStatus=75
RestartSec=2s
KillMode=mixed
TimeoutStopSec=20s

[Install]
WantedBy=multi-user.target
UNIT

sudo tee /etc/systemd/system/home-server-vnc.service >/dev/null <<UNIT
[Unit]
Description=Home Server XFCE VNC session (:1)
Wants=user@$USER_UID.service
After=network.target user@$USER_UID.service

[Service]
Type=simple
User=$USER_NAME
Environment="HOME=$HOME" "XDG_RUNTIME_DIR=/run/user/$USER_UID"
ExecStartPre=-/usr/bin/vncserver -kill :1 -clean
ExecStart=/usr/bin/vncserver :1 -fg -localhost yes -geometry 1600x900 -depth 24 -xstartup "$HOME/.vnc/xstartup"
ExecStop=-/usr/bin/vncserver -kill :1 -clean
Restart=on-failure
RestartSec=2s
TimeoutStopSec=15s

[Install]
WantedBy=multi-user.target
UNIT

sudo tee /etc/systemd/system/home-server-game-lifecycle.service >/dev/null <<UNIT
[Unit]
Description=Home Server Minecraft startup and clean shutdown
Wants=docker.service
After=docker.service
Before=home-server.service

[Service]
Type=oneshot
RemainAfterExit=yes
User=$USER_NAME
Environment="HOME=$HOME"
ExecStart=/bin/bash "$ROOT/deploy/game-lifecycle.sh" start
ExecStop=/bin/bash "$ROOT/deploy/game-lifecycle.sh" stop
TimeoutStartSec=45s
TimeoutStopSec=80s

[Install]
WantedBy=multi-user.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable home-server-game-lifecycle home-server-vnc home-server
sudo systemctl start home-server-game-lifecycle
sudo systemctl restart home-server-vnc home-server
echo "Home Server system services are enabled at boot."

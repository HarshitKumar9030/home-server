#!/usr/bin/env bash
# Home Server installer for Ubuntu Server (run as your normal user, not root).
# Builds the Rust core + Next.js UI, sets up VNC for the XFCE desktop, xrdp, SSH,
# and installs systemd services. Re-run any time to update.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$(id -un)"

echo "==> System packages"
sudo apt-get update -y
sudo apt-get install -y build-essential pkg-config curl git openssh-server xrdp \
  tigervnc-standalone-server tigervnc-common dbus-x11

echo "==> Docker and Chromium (apps and remote browsers)"
command -v docker >/dev/null || { curl -fsSL https://get.docker.com | sudo sh; sudo usermod -aG docker "$USER_NAME"; }
command -v chromium >/dev/null || sudo snap install chromium
# Lets per-user services (remote browsers) keep running with nobody logged in.
sudo loginctl enable-linger "$USER_NAME"

echo "==> Rust + Node"
command -v cargo >/dev/null || { curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y; }
source "$HOME/.cargo/env"
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "==> Build"
(cd "$ROOT/web" && npm ci && NEXT_TELEMETRY_DISABLED=1 npm run build)
(cd "$ROOT/server" && cargo build --release)

echo "==> Config"
if [ ! -f "$ROOT/server/.env" ]; then
  read -rsp "Dashboard password: " PW; echo
  read -rp "Gemini API key (https://aistudio.google.com/apikey): " KEY
  cat > "$ROOT/server/.env" <<EOF
HS_PASSWORD=$PW
HS_SECRET=$(openssl rand -hex 32)
GEMINI_API_KEY=$KEY
GEMINI_MODEL=gemini-3.8-flash
HS_BIND=127.0.0.1:8080
HS_WEB_DIR=$ROOT/web/out
HS_VNC_ADDR=127.0.0.1:5901
HS_NAS_ROOT=/srv/nas
EOF
  sudo mkdir -p /srv/nas && sudo chown "$USER_NAME:$USER_NAME" /srv/nas
  chmod 600 "$ROOT/server/.env"
fi

echo "==> VNC (XFCE on display :1, localhost only)"
mkdir -p "$HOME/.vnc"
if [ ! -f "$HOME/.vnc/passwd" ]; then echo "Set a VNC password (used by the Desktop tab):"; vncpasswd; fi
cat > "$HOME/.vnc/xstartup" <<'EOF'
#!/bin/sh
unset SESSION_MANAGER DBUS_SESSION_BUS_ADDRESS
exec startxfce4
EOF
chmod +x "$HOME/.vnc/xstartup"
# xrdp also starts XFCE for native RDP clients (over Tailscale).
echo "startxfce4" > "$HOME/.xsession"

echo "==> systemd services"
sudo tee /etc/systemd/system/home-server.service >/dev/null <<EOF
[Unit]
Description=Home Server dashboard
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$ROOT/server
EnvironmentFile=$ROOT/server/.env
Environment=SHELL=/bin/bash HOME=$HOME XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
ExecStart=$ROOT/server/target/release/home-server
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/home-server-vnc.service >/dev/null <<EOF
[Unit]
Description=Home Server XFCE VNC session (:1)
After=network.target

[Service]
Type=forking
User=$USER_NAME
ExecStartPre=-/usr/bin/vncserver -kill :1
ExecStart=/usr/bin/vncserver :1 -localhost yes -geometry 1600x900 -depth 24
ExecStop=/usr/bin/vncserver -kill :1
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF

# Narrow passwordless sudo for the dashboard: SMART health, service controls, power.
sudo tee /etc/sudoers.d/home-server >/dev/null <<EOF
$USER_NAME ALL=(root) NOPASSWD: /usr/sbin/smartctl -H *, /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl restart *, /usr/bin/systemctl reboot, /usr/bin/systemctl poweroff, /usr/sbin/shutdown, /usr/bin/cloudflared service install *, /usr/bin/cloudflared service uninstall, /usr/bin/tailscale funnel *, /usr/bin/tailscale serve *
EOF
sudo chmod 440 /etc/sudoers.d/home-server
sudo visudo -cf /etc/sudoers.d/home-server

sudo systemctl daemon-reload
sudo systemctl enable --now ssh xrdp home-server-vnc home-server
sudo systemctl restart home-server

# A laptop server should never sleep when the lid closes.
sudo sed -i 's/^#\?HandleLidSwitch=.*/HandleLidSwitch=ignore/; s/^#\?HandleLidSwitchExternalPower=.*/HandleLidSwitchExternalPower=ignore/' /etc/systemd/logind.conf
sudo systemctl restart systemd-logind || true

echo
echo "Home Server is running on http://127.0.0.1:8080 (local only)."
echo "Next: set up the NAS share with  ./deploy/nas.sh  (optionally ./deploy/nas.sh /dev/sdX1)"
echo "Then make it reachable everywhere with  ./deploy/tunnel.sh tailscale"

#!/usr/bin/env bash
# Folioo home server installer for Ubuntu Server (run as your normal user, not root).
# Builds the Rust core + Next.js UI, sets up VNC for the XFCE desktop, xrdp, SSH,
# and installs systemd services. Re-run any time to update.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$(id -un)"

echo "==> System packages"
sudo apt-get update -y
sudo apt-get install -y build-essential pkg-config curl git openssh-server xrdp \
  tigervnc-standalone-server tigervnc-common dbus-x11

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
FOLIOO_PASSWORD=$PW
FOLIOO_SECRET=$(openssl rand -hex 32)
GEMINI_API_KEY=$KEY
GEMINI_MODEL=gemini-3.8-flash
FOLIOO_BIND=127.0.0.1:8080
FOLIOO_WEB_DIR=$ROOT/web/out
FOLIOO_VNC_ADDR=127.0.0.1:5901
FOLIOO_NAS_ROOT=/srv/nas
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
sudo tee /etc/systemd/system/folioo.service >/dev/null <<EOF
[Unit]
Description=Folioo home server dashboard
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$ROOT/server
EnvironmentFile=$ROOT/server/.env
Environment=SHELL=/bin/bash HOME=$HOME
ExecStart=$ROOT/server/target/release/folioo-server
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/folioo-vnc.service >/dev/null <<EOF
[Unit]
Description=Folioo XFCE VNC session (:1)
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

sudo systemctl daemon-reload
sudo systemctl enable --now ssh xrdp folioo-vnc folioo
sudo systemctl restart folioo

# A laptop server should never sleep when the lid closes.
sudo sed -i 's/^#\?HandleLidSwitch=.*/HandleLidSwitch=ignore/; s/^#\?HandleLidSwitchExternalPower=.*/HandleLidSwitchExternalPower=ignore/' /etc/systemd/logind.conf
sudo systemctl restart systemd-logind || true

echo
echo "Folioo is running on http://127.0.0.1:8080 (local only)."
echo "Next: set up the NAS share with  ./deploy/nas.sh  (optionally ./deploy/nas.sh /dev/sdX1)"
echo "Then make it reachable everywhere with  ./deploy/tunnel.sh tailscale"

#!/usr/bin/env bash
# Home Server installer for Ubuntu Server (run as your normal user, not root).
# Builds the Rust core + Next.js UI, sets up VNC for the XFCE desktop, xrdp, SSH,
# and installs systemd services. Re-run any time to update.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$(id -un)"

echo "==> System packages"
sudo apt-get update -y
sudo apt-get install -y build-essential pkg-config curl git rsync openssh-server xrdp \
  tigervnc-standalone-server tigervnc-common dbus-x11

echo "==> Docker and Chromium (apps and remote browsers)"
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER_NAME"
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
(cd "$ROOT/server" && HS_BUILD_REVISION="$(git -C "$ROOT" rev-parse HEAD)" cargo build --locked --release)

echo "==> Config"
if [ ! -f "$ROOT/server/.env" ]; then
  read -rsp "Dashboard password: " PW; echo
  read -rp "Gemini API key (https://aistudio.google.com/apikey): " KEY
  cat > "$ROOT/server/.env" <<EOF
HS_PASSWORD=$PW
HS_SECRET=$(openssl rand -hex 32)
GEMINI_API_KEY=$KEY
GEMINI_MODEL=gemini-3.8-flash
HS_BIND=0.0.0.0:8080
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
# XFCE session, LightDM handling and remote-desktop fixes live in one place.
"$ROOT/deploy/desktop.sh" auto

# Narrow passwordless sudo for the dashboard: SMART health, service controls, power.
sudo tee /etc/sudoers.d/home-server >/dev/null <<EOF
$USER_NAME ALL=(root) NOPASSWD: /usr/sbin/smartctl -H *, /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl restart *, /usr/bin/systemctl reboot, /usr/bin/systemctl poweroff, /usr/sbin/shutdown, /usr/bin/cloudflared service install *, /usr/bin/cloudflared service uninstall, /usr/bin/tailscale funnel *, /usr/bin/tailscale serve *
EOF
sudo chmod 440 /etc/sudoers.d/home-server
sudo visudo -cf /etc/sudoers.d/home-server

"$ROOT/deploy/services.sh"
git -C "$ROOT" rev-parse HEAD > "$ROOT/server/target/release/.home-server-revision"
sudo systemctl enable --now ssh xrdp

# A laptop server should never sleep when the lid closes.
sudo sed -i 's/^#\?HandleLidSwitch=.*/HandleLidSwitch=ignore/; s/^#\?HandleLidSwitchExternalPower=.*/HandleLidSwitchExternalPower=ignore/' /etc/systemd/logind.conf
sudo systemctl restart systemd-logind || true

echo
echo "Home Server is running. For a new install, use http://<server-LAN-IP>:8080 from your network."
echo "Find the active listening address in System → Local network access."
echo "Next: set up the NAS share with  ./deploy/nas.sh  (optionally ./deploy/nas.sh /dev/sdX1)"
echo "Then make it reachable everywhere with  ./deploy/tunnel.sh tailscale"

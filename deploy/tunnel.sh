#!/usr/bin/env bash
# Reach the server from anywhere without a static IP or port forwarding (works behind
# Airtel CGNAT). Both options make OUTBOUND connections only.
#
#   ./deploy/tunnel.sh tailscale      private mesh: native SSH + RDP + dashboard from your devices
#   ./deploy/tunnel.sh cloudflare     public HTTPS URL for the dashboard (quick tunnel, random URL)
#   ./deploy/tunnel.sh cloudflare-named <hostname>   stable URL on your own Cloudflare domain
set -euo pipefail
mode="${1:-}"

install_cloudflared() {
  command -v cloudflared >/dev/null && return
  sudo mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" \
    | sudo tee /etc/apt/sources.list.d/cloudflared.list
  sudo apt-get update -y && sudo apt-get install -y cloudflared
}

case "$mode" in
  tailscale)
    command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
    sudo tailscale up --ssh
    # Serve the dashboard over HTTPS inside your tailnet: https://<host>.<tailnet>.ts.net
    sudo tailscale serve --bg 8080
    echo "SSH:  ssh $(id -un)@$(tailscale ip -4 | head -1)   (or tailscale ssh)"
    echo "RDP:  $(tailscale ip -4 | head -1):3389 in Microsoft Remote Desktop"
    tailscale serve status
    ;;
  cloudflare)
    install_cloudflared
    echo "Starting a quick tunnel (URL changes on restart; use cloudflare-named for a fixed one)..."
    cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8080
    ;;
  cloudflare-named)
    host="${2:?usage: tunnel.sh cloudflare-named dash.example.com}"
    install_cloudflared
    cloudflared tunnel login
    cloudflared tunnel create home-server || true
    cloudflared tunnel route dns home-server "$host"
    id="$(cloudflared tunnel list | awk '/ home-server /{print $1}')"
    mkdir -p "$HOME/.cloudflared"
    cat > "$HOME/.cloudflared/config.yml" <<EOF
tunnel: $id
credentials-file: $HOME/.cloudflared/$id.json
ingress:
  - hostname: $host
    service: http://127.0.0.1:8080
  - service: http_status:404
EOF
    sudo cloudflared --config "$HOME/.cloudflared/config.yml" service install
    echo "Dashboard: https://$host"
    ;;
  *)
    sed -n '2,9p' "$0"; exit 1 ;;
esac

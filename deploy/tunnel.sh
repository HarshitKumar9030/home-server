#!/usr/bin/env bash
# Reach the server from anywhere without a static IP or port forwarding (works behind
# Airtel CGNAT). Both options make OUTBOUND connections only.
#
#   ./deploy/tunnel.sh tailscale      private mesh: native SSH + RDP + dashboard from your devices
#   ./deploy/tunnel.sh funnel         fixed public URL with no domain: https://<machine>.<tailnet>.ts.net
#   ./deploy/tunnel.sh cloudflare-token <TOKEN> [domain]   your own domain, token from Cloudflare Zero Trust
#   ./deploy/tunnel.sh cloudflare-named <hostname>   your own domain, set up from the terminal (browser login)
#   ./deploy/tunnel.sh cloudflare     temporary test URL only: it changes on every restart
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
  funnel)
    command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
    sudo tailscale up --ssh
    sudo tailscale funnel --bg 8080
    echo "Public, fixed URL: https://$(tailscale status --json | python3 -c 'import sys,json;print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
    echo "If Funnel is refused, enable it once for your tailnet at https://login.tailscale.com/admin/acls (nodeAttrs: funnel)."
    ;;
  cloudflare-token)
    token="${2:?usage: tunnel.sh cloudflare-token <TOKEN> [dash.example.com]}"
    install_cloudflared
    sudo cloudflared service uninstall 2>/dev/null || true
    sudo cloudflared service install "$token"
    if [ -n "${3:-}" ]; then
      env="$(dirname "$0")/../server/.env"
      grep -q '^HS_PUBLIC_URL=' "$env" 2>/dev/null && sed -i "s|^HS_PUBLIC_URL=.*|HS_PUBLIC_URL=https://$3|" "$env" || echo "HS_PUBLIC_URL=https://$3" >> "$env"
      sudo systemctl restart home-server || true
    fi
    echo "Tunnel installed as a service. In Cloudflare, give it a Public Hostname pointing to http://localhost:8080."
    echo "Dashboard: https://${3:-<your hostname>}  (stays the same across reboots)"
    ;;
  cloudflare)
    echo "Note: this quick tunnel gets a NEW random URL every time. For a fixed one use 'funnel' or 'cloudflare-token'."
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
    env="$(dirname "$0")/../server/.env"
    grep -q '^HS_PUBLIC_URL=' "$env" 2>/dev/null && sed -i "s|^HS_PUBLIC_URL=.*|HS_PUBLIC_URL=https://$host|" "$env" || echo "HS_PUBLIC_URL=https://$host" >> "$env"
    sudo systemctl restart home-server || true
    echo "Dashboard: https://$host"
    ;;
  *)
    sed -n '2,9p' "$0"; exit 1 ;;
esac

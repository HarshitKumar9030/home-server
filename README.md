# home-server

**Folioo**: an AI-native dashboard for a home server, with a Rust core and a Next.js UI.
Powered by Folioo.

- **Overview**: live CPU, per-core load, memory, disks, network, temperature, battery
- **Folioo AI**: chat with Gemini (`gemini-3.8-flash` by default), which can run commands, read and write files and check stats on the server
- **Agents**: Gemini spawns background agents (or you do) for long jobs like "install Jellyfin with Docker", with a live step log and a stop button
- **Terminal**: a real PTY shell in the browser (xterm.js over WebSocket)
- **Desktop**: your XFCE session in the browser (noVNC over the same tunnel); native RDP through xrdp
- **Services / Processes**: systemd units with start, stop and restart, plus the top processes

## Layout

```
server/   Rust (axum) core: API, auth, PTY, VNC bridge, Gemini tool loop, agents
web/      Next.js app, statically exported and served by the Rust binary
deploy/   install.sh (build + systemd + VNC + xrdp), tunnel.sh (Tailscale / Cloudflare)
```

## Install on the server

```bash
git clone https://github.com/HarshitKumar9030/home-server.git && cd home-server
./deploy/install.sh
```

It asks for a dashboard password, a Gemini API key and a VNC password. The dashboard listens on `127.0.0.1:8080` only.

## Reach it from anywhere (no static IP, no port forwarding)

The Airtel router sits behind CGNAT, so nothing inbound works. Both options connect outbound:

| | Command | Gives you |
|---|---|---|
| Tailscale (recommended) | `./deploy/tunnel.sh tailscale` | Private HTTPS dashboard, native **SSH** and **RDP** from your own devices |
| Cloudflare quick | `./deploy/tunnel.sh cloudflare` | A public `*.trycloudflare.com` URL, random on every restart |
| Cloudflare named | `./deploy/tunnel.sh cloudflare-named dash.yourdomain.com` | A stable public URL (needs a domain on Cloudflare) |

The terminal and desktop work in the browser through any of these. Use both: Tailscale for SSH and RDP, Cloudflare for the dashboard on devices that don't have Tailscale.

## Security

The dashboard is a root-capable shell on the internet. Use a long password; sessions are signed, HttpOnly, Secure and SameSite=Strict cookies. For extra safety, put **Cloudflare Access** (free) in front of the named tunnel. The AI runs as your user, and only has `sudo` if you allow passwordless sudo. Service controls use `sudo -n systemctl`, so add a sudoers rule if you want them to work:

```
youruser ALL=(root) NOPASSWD: /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl restart *
```

## Develop

```bash
cd server && cp .env.example .env && FOLIOO_INSECURE_COOKIE=1 cargo run
cd web && npm install && npm run dev   # http://localhost:3000, proxies /api to :8080
```

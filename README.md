<p align="center">
  <img src="landing/public/og.png" alt="Home Server: your old laptop, now a home server" width="100%" />
</p>

<h1 align="center">Home Server</h1>

<p align="center">
  Turn a spare laptop into a NAS, an app host and a remote desktop, run by an AI assistant.<br />
  No static IP. No port forwarding.
</p>

<p align="center">
  <a href="https://homeserver.harshit.page">Website</a> ·
  <a href="https://www.harshit.page/scrawl/building-my-own-home-server">The build story</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-ff4f8b" />
  <img alt="Rust" src="https://img.shields.io/badge/core-Rust-000000?logo=rust" />
  <img alt="Next.js" src="https://img.shields.io/badge/UI-Next.js-000000?logo=nextdotjs" />
  <img alt="Ubuntu" src="https://img.shields.io/badge/runs%20on-Ubuntu%20Server-E95420?logo=ubuntu&logoColor=white" />
</p>

## Features

- **AI assistant** that runs commands, edits files, installs apps and schedules jobs, showing every step. Gemini built in; add Ollama, OpenRouter, OpenAI, Grok or any OpenAI-compatible model. Saved chats with markdown.
- **NAS** over Samba, with a file browser, drag-and-drop upload, undoable trash and SMART drive health.
- **One-click apps**: Minecraft, Jellyfin, Immich, Nextcloud, Vaultwarden, AdGuard Home, Home Assistant and more, each a Docker Compose app that keeps its data.
- **Remote access** behind CGNAT through Tailscale or a Cloudflare Tunnel on your own domain.
- **Terminal, desktop and browser** in the dashboard: a real shell, XFCE over noVNC and RDP, and a persistent remote Chromium.
- **Monitoring**: live stats, 24 hours of history, containers, services, logs and alerts for heat, full disks and running on battery.
- **One-click updates** that keep settings, files, apps and chats.

## How it works

```
server/   Rust (axum) core: API, auth, terminal, VNC bridge, AI tool loop, agents
web/      Next.js dashboard, statically exported and served by the Rust binary
deploy/   install, update, NAS, desktop and tunnel scripts
landing/  homeserver.harshit.page, a separate Next.js app
```

One Rust binary serves the API, the terminal, the desktop bridge and the UI, and listens on `127.0.0.1:8080` only. Everything public goes through an outbound tunnel.

Built and tested on a 6-year-old laptop: 8th-gen Intel Core i5, 16 GB of RAM, Ubuntu Server.

## Quick start

```bash
git clone https://github.com/HarshitKumar9030/home-server.git && cd home-server
./deploy/install.sh
```

It asks for a dashboard password, a Gemini API key and a VNC password. The dashboard listens on `127.0.0.1:8080` only.

Then set up the NAS. With no argument it shares `/srv/nas`; give it a partition to mount an extra drive there (by UUID, survives reboots):

```bash
./deploy/nas.sh            # or: ./deploy/nas.sh /dev/sdb1
```

It installs Samba and smartmontools, creates the `nas` share, and adds a narrow sudoers rule so the dashboard can read SMART health, restart services and reboot.

## Update a running server

Click **Update now** in **System → Home Server updates**, or run:

```bash
./deploy/update.sh
```

It pulls, rebuilds and restarts in place. Settings, files, apps and chats are kept.

## Desktop (LightDM and XFCE)

`install.sh` runs `deploy/desktop.sh auto`: if LightDM is on the laptop it stays, and remote XFCE sessions (browser, VNC, RDP) run alongside it without black screens or password pop-ups. Prefer no login screen on the laptop to save memory?

```bash
./deploy/desktop.sh headless   # or: ./deploy/desktop.sh local
```

## Reach it from anywhere (no static IP, no port forwarding)

Most home internet sits behind CGNAT, so nothing can connect in. Every option here connects outbound:

| | Command | Gives you |
|---|---|---|
| Tailscale (recommended) | `./deploy/tunnel.sh tailscale` | Private HTTPS dashboard, native **SSH** and **RDP** from your own devices |
| **Your own domain** | `./deploy/tunnel.sh cloudflare-token <TOKEN> dash.yourdomain.com` | A fixed public URL on your domain. Or paste the token in **Network → Your address** |
| Free fixed URL, no domain | `./deploy/tunnel.sh funnel` | A permanent `https://<machine>.<tailnet>.ts.net` via Tailscale Funnel |
| Your domain, terminal setup | `./deploy/tunnel.sh cloudflare-named dash.yourdomain.com` | Same as the token route, set up with a browser login |
| Quick test only | `./deploy/tunnel.sh cloudflare` | A random `*.trycloudflare.com` URL that changes every restart |

For the token route: in Cloudflare Zero Trust create a tunnel, add a public hostname pointing to `http://localhost:8080`, and copy the token. cloudflared runs as a service, so the address survives reboots.

The terminal and desktop work in the browser through any of these. Use both: Tailscale for SSH and RDP, Cloudflare for the dashboard on devices that don't have Tailscale.

## Security

The dashboard is a root-capable shell on the internet. Use a long password; sessions are signed, HttpOnly, Secure and SameSite=Strict cookies. For extra safety, put **Cloudflare Access** (free) in front of the named tunnel. The AI runs as your user, and only has `sudo` if you allow passwordless sudo. Service controls use `sudo -n systemctl`, so add a sudoers rule if you want them to work:

```
youruser ALL=(root) NOPASSWD: /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl restart *
```

## Development

```bash
cd server && cp .env.example .env && HS_INSECURE_COOKIE=1 cargo run   # API on :8080
cd web && npm install && npm run dev                                 # http://localhost:3000, proxies /api to :8080
cd landing && npm install && npm run dev                             # http://localhost:3100
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and conventions.

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first, and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © [Harshit](https://harshit.page). Powered by [Folioo](https://folioo.tech).

# home-server

**Home Server**: an AI-native dashboard for a home server, with a Rust core and a Next.js UI.
Powered by Folioo. Made by [Harshit](https://harshit.page).

- **Overview**: live CPU, per-core load, memory, disks, network, temperature, battery
- **Assistant**: streams live from Gemini with a status line (Thinking, Researching, Running, Writing), a model picker that lists the models your key can use, and hold-to-think-harder sending (Quick, Think, Think deeply). It can run commands, read and write files, search the web and add to your to-do list
- **More AI models**: besides Gemini, add any OpenAI-compatible provider (Ollama, LM Studio, OpenRouter, OpenAI, Groq, Anthropic, ...) on the System page, or ask the assistant to install and register one. Their models appear in the model picker and get the same tools
- **A capable agent**: beyond commands and files it can call HTTP APIs, add AI providers, remember facts across chats, create persistent scheduled tasks (systemd timers), add any Docker Compose app to the Apps page, and send you notifications
- **Web search agent**: Gemini grounded with Google Search, with source cards and inline citations; the assistant and background agents can call it too
- **Notifications**: a bell for agents finishing, apps installed, a nearly full disk, heat, memory, running on battery and failed services, each also shown as a toast
- **To-do list** on the overview, shared with the assistant
- **Agents**: Gemini spawns background agents (or you do) for long jobs like "install Jellyfin with Docker", with a live step log and a stop button
- **Terminal**: a real PTY shell in the browser (xterm.js over WebSocket)
- **Desktop**: your XFCE session in the browser (noVNC over the same tunnel); native RDP through xrdp
- **Storage (NAS)**: file manager over `/srv/nas` with drag-and-drop upload, download, rename and a recoverable trash; Samba shares for every device on your network; drive list with SMART health
- **History graphs**: CPU, memory, network, disk I/O and temperature sampled every 5 s, kept for 24 h, with a scrubbable chart
- **Containers**: Docker containers with state, ports, CPU and memory, start/stop/restart and logs
- **Logs**: live journald viewer filtered by unit, level and text
- **Network**: Wi-Fi signal, interfaces, Tailscale devices, Cloudflare Tunnel status, listening ports
- **System**: pending apt updates (upgrade via an agent), reboot and shutdown, light and dark themes
- **Apps**: one-click Docker apps (Minecraft Java and Bedrock with a live console, Jellyfin, Nextcloud, Immich, Vaultwarden, Uptime Kuma, AdGuard Home, Home Assistant, VS Code, qBittorrent, Syncthing); start, stop, update, logs, uninstall that keeps data
- **Browser**: headless Chromium sessions on the server, streamed into the dashboard; they keep running (downloads, logins) after you close the tab or restart the dashboard, and resume with their profile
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

## Landing page

A static product page lives in `landing/` (open `landing/index.html`, or host the folder anywhere).

## Reach it from anywhere (no static IP, no port forwarding)

The Airtel router sits behind CGNAT, so nothing inbound works. Both options connect outbound:

| | Command | Gives you |
|---|---|---|
| Tailscale (recommended) | `./deploy/tunnel.sh tailscale` | Private HTTPS dashboard, native **SSH** and **RDP** from your own devices |
| **Your own domain** | `./deploy/tunnel.sh cloudflare-token <TOKEN> dash.yourdomain.com` | A fixed public URL on your domain. Or paste the token in **Network → Your address** |
| Free fixed URL, no domain | `./deploy/tunnel.sh funnel` | A permanent `https://<machine>.<tailnet>.ts.net` via Tailscale Funnel |
| Your domain, terminal setup | `./deploy/tunnel.sh cloudflare-named dash.yourdomain.com` | Same as the token route, set up with a browser login |
| Quick test only | `./deploy/tunnel.sh cloudflare` | A random `*.trycloudflare.com` URL that changes every restart |

For the token route: in Cloudflare Zero Trust create a tunnel, add a public hostname pointing to `http://localhost:8080`, and copy the token. cloudflared runs as a service, so the address survives reboots.

The terminal and desktop work in the browser through any of these. Use both: Tailscale for SSH and RDP, Cloudflare for the dashboard on devices that don't have Tailscale.

## Design

The UI follows the Stageshow design language: one warm neutral family, five inks and a single blue accent, status colors only for status, depth from surface steps on dark, 12px insets, sentence case, and one big number per card. The overview chart scrubs like the chart-scrub example: a hairline and dot follow the pointer and the headline value follows the point under it.

## Security

The dashboard is a root-capable shell on the internet. Use a long password; sessions are signed, HttpOnly, Secure and SameSite=Strict cookies. For extra safety, put **Cloudflare Access** (free) in front of the named tunnel. The AI runs as your user, and only has `sudo` if you allow passwordless sudo. Service controls use `sudo -n systemctl`, so add a sudoers rule if you want them to work:

```
youruser ALL=(root) NOPASSWD: /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl restart *
```

## Develop

```bash
cd server && cp .env.example .env && HS_INSECURE_COOKIE=1 cargo run
cd web && npm install && npm run dev   # http://localhost:3000, proxies /api to :8080
```

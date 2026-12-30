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

## Voice assistant

Open **Voice** and select **Start talking** for a live conversation with Gemini
Live. Speak normally and interrupt whenever you like. Voice can look up live
server stats and search the web, but it cannot change anything.

To have the server act on what you say, select **Talk** in the **Assistant**.
Calls there have the same tools as the chat, ask before risky steps, and are
saved as a chat you can carry on by typing.

Live conversations need `GEMINI_API_KEY` in `server/.env` and an HTTPS address,
because browsers only share the microphone over HTTPS. The key stays on the
server. During a call your microphone audio goes to Gemini, and the call ends
when you leave the screen. Set `GEMINI_LIVE_MODEL` to use another Live model.

For hands-free use, or where live conversations are unavailable, choose
**Wait for “Hello”**. Only requests after the wake word are sent to Home Server.
Supported browsers may use an online speech recognition service. The Android app
uses on-device recognition and playback when the English speech packs are
installed.

### Use a speaker connected to Ubuntu

After updating Home Server, run `./deploy/speaker.sh` once as the Home Server
user on Ubuntu. It installs Vosk for local speech recognition. Replies use
Gemini text-to-speech and fall back to offline eSpeak NG if unavailable. Open **Voice → Server speaker**, choose the microphone
and speaker, test playback, and start listening. The setting survives restarts
and works with the dashboard closed. Audio before “Hello” is processed in
memory on Ubuntu. Gemini receives the transcribed request and recent replies.
After “Hello”, you have up to 25 seconds to start speaking. The assistant
allows pauses while you finish and resumes listening after playback.

The server user needs a working PipeWire-Pulse or PulseAudio session. If the
laptop is headless, run `./deploy/speaker.sh --headless` to configure PipeWire
for the lingering Home Server user. If setup adds the user to the audio group,
reboot for the services to pick up the new device permissions. For a Bluetooth
speaker, select the headset or hands-free profile if its microphone is missing
from the list. A USB audio device can expose both input and output without
Bluetooth profile switching. If the selected device disconnects, Home Server
retries it and keeps the same device selection.


## Features

- **AI assistant** that runs commands, edits files, installs apps and schedules jobs, showing every step. Gemini built in; add Ollama, OpenRouter, OpenAI, Grok or any OpenAI-compatible model. Saved chats with markdown.
- **NAS** over Samba, with a file browser, drag-and-drop upload, inline image and media previews, undoable trash and SMART drive health.
- **One-click apps**: Minecraft, Jellyfin, Immich, Nextcloud, Vaultwarden, AdGuard Home, Home Assistant and more, each a Docker Compose app that keeps its data.
- **App dashboards** with container status, CPU and memory, logs and controls. Minecraft Java has a live player list and world-save action. Java and Bedrock both have a console.
- **Image generation** inside saved assistant chats via Gemini, OpenAI, or xAI.
- **Gmail outbox** for assistant and agent drafts, with a dashboard review and send action.
- **Local and remote access** over IPv4 on your LAN, or behind CGNAT through Tailscale or a Cloudflare Tunnel.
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

One Rust binary serves the API, terminal, desktop bridge and UI. New installations listen on `0.0.0.0:8080` for LAN access. **System → Local network access** switches between all IPv4 interfaces and loopback. Existing installations keep their configured bind until changed.

Built and tested on a 6-year-old laptop: 8th-gen Intel Core i5, 16 GB of RAM, Ubuntu Server.

## Quick start

```bash
git clone https://github.com/HarshitKumar9030/home-server.git && cd home-server
./deploy/install.sh
```

It asks for a dashboard password, a Gemini API key and a VNC password. Open `http://<server-LAN-IP>:8080` from your trusted home network. Use an HTTPS tunnel when connecting over an untrusted network.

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

It pulls, rebuilds and restarts in place. Settings, files, apps and chats are kept. If you already pulled manually and are upgrading from an older release, use `./deploy/update.sh --force`. The dashboard now reports the revision built into the running binary.

For an installation made before the headless service update, refresh the systemd units once after updating. This restarts the dashboard and VNC, and prompts for sudo.

```bash
./deploy/services.sh
```

## Desktop (LightDM and XFCE)

`install.sh` runs `deploy/desktop.sh auto`: if LightDM is on the laptop it stays, and remote XFCE sessions (browser, VNC, RDP) run alongside it without black screens or password pop-ups. Prefer no login screen on the laptop to save memory?

```bash
./deploy/desktop.sh headless   # or: ./deploy/desktop.sh local
```

The dashboard and TigerVNC run as systemd system services at boot in either mode. In headless mode, the machine can boot, reboot and shut down without a desktop login. The Minecraft lifecycle service lets running Java and Bedrock worlds save before Docker stops, then starts those same containers on the next boot. Servers you stopped manually stay stopped.

## Pterodactyl game servers

Home Server can connect to a Pterodactyl 1.x Panel with a configured Wings node. **Game servers** lists the Panel's servers, creates additional instances from any available egg, and lets you choose a free IP and port and set CPU, memory and disk limits. With a Client API key for the server owner, you can also read live resource usage, control power and send console commands. Open the full Panel for the live console, files, backups and schedules. Existing Home Server Docker apps and their data stay in place.

1. Follow the official [Panel installation](https://docs.pterodactyl.io/v1/panel/getting-started) and [Wings setup](https://docs.pterodactyl.io/v1/wings/installing) guides if you do not have them running. Add at least one free allocation to the node for each server you plan to create. Choose ports that your existing Docker apps are not using.
2. Add these values to `server/.env` on the Home Server host. Use HTTPS for a remote Panel. HTTP is supported for a Panel reached on localhost.

   ```dotenv
   HS_PTERODACTYL_URL=https://panel.example.com/
   HS_PTERODACTYL_APPLICATION_KEY=
   HS_PTERODACTYL_CLIENT_KEY=
   HS_PTERODACTYL_OWNER_ID=
   ```

   Give the Application API key read access to servers, nodes, nests, eggs and allocations, plus server write access for creation and limit changes. The owner ID is the Panel's numeric user ID. The optional Client API key belongs to a Panel user authorized on the servers you want to control.

3. Restart Home Server and open **Game servers**. Choose the game template, node, address and limits for each instance. CPU `100%` is one full core, and memory and disk are in MiB.

## Dashboard password

Use **System → Dashboard password** to change the password while signed in. Password changes are saved in `~/.local/share/home-server/dashboard-password` under the service account and take precedence over `HS_PASSWORD` in `server/.env`. For local recovery, set `HS_PASSWORD` in `server/.env`, move the password override out of that directory, and restart the Home Server service.

## Image generation

Select **Create image** in the assistant, choose an image model, and describe what you want. Images are stored on the server with the chat and can be downloaded from the conversation. Gemini uses the configured `GEMINI_API_KEY`. OpenAI uses a configured OpenAI provider on System or `OPENAI_IMAGE_API_KEY` in `server/.env`. For Grok Imagine, add the Grok provider with an xAI key in System or set `XAI_API_KEY` in `server/.env` and restart. Your provider may require image-model access and billing.

## Gmail for the assistant

1. Enable Gmail API in a Google Cloud project and create an OAuth client. Authorize it as the Gmail account that will send the messages and obtain an offline refresh token with only the `https://www.googleapis.com/auth/gmail.send` scope. See [Gmail server-side authorization](https://developers.google.com/workspace/gmail/api/auth/web-server) for setup. For an external app in Testing, add yourself as a test user and account for Google's refresh token expiry.
2. Set `GMAIL_ACCOUNT`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` in `server/.env`. Set the file mode to `600` and restart Home Server.
3. Ask the assistant or an agent to draft a message to a specific address. In **System → Gmail outbox**, review the recipient, subject and complete body, then select **Send email**. If delivery is unconfirmed, check Gmail Sent before drafting a replacement.

The Gmail tool queues one recipient per draft and has send-only credentials. The server account can read its environment file and also runs the assistant's shell tools, so use this integration with a trusted server and trusted assistant workflows.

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

The dashboard provides an administrative shell. Use a long password. Sessions are signed, HttpOnly and SameSite=Strict. Tunnel sessions use Secure cookies. Direct LAN HTTP from a private IPv4 address uses a session cookie without the Secure flag. Keep port 8080 off the public internet and disable LAN access on shared networks. For extra safety, put **Cloudflare Access** (free) in front of the named tunnel. The AI runs as your user, and only has `sudo` if you allow passwordless sudo. Service controls use `sudo -n systemctl`, so add a sudoers rule if you want them to work:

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

The dashboard’s audio preview uses [Rare UI Voice Note](https://www.rareui.com/components/voicenote).

On the Ubuntu host, `sudo deploy/pterodactyl.sh panel` installs the loopback-only
Panel, `sudo deploy/pterodactyl.sh admin` creates the first admin interactively,
and `sudo deploy/pterodactyl.sh wings` installs the Wings system service.
Register the node, install its configuration, and configure the API keys as
described above. On a host already connected to Tailscale,
`sudo deploy/pterodactyl.sh serve` adds private HTTPS on port 9080 and updates
the dashboard's Panel link. Connect your browser device to the same tailnet.
The Panel link covers the Panel web app. Browser console and file transfers also
need client access to the Wings endpoint.

If Minecraft installation logs show DNS timeouts, run
`sudo deploy/pterodactyl.sh minecraft-fix` on the host. It first verifies
download access from the Wings Docker network, then clears the known failing
Wings DNS defaults and adds Java 25 to the Vanilla template. This keeps existing
server files and does not create a game server.

System updates rebuild the dashboard only when files under `web/` change and
rebuild and restart the Rust service only when files under `server/` change.
Dashboard builds go to a staging directory before publication. The updater
requires `rsync`, which the installer includes. Existing hosts missing it can
install it with `sudo apt-get install rsync`. For a full manual rebuild, run
`./deploy/update.sh --force`.

For an existing public Panel Funnel on 8443 with a private HTTP Wings node,
install nginx and run `sudo deploy/pterodactyl.sh console-funnel 172.20.0.1:8081`,
substituting the actual private Wings endpoint. This adds a same-origin console
WebSocket route and preserves the Panel's private Wings API connection. The
route checks the Panel origin and relies on Wings to validate each console
token. This recipe assumes Wings uses the local Panel URL
`http://127.0.0.1:9080`.

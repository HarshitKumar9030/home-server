# Contributing to Home Server

Thanks for helping. Bug reports, fixes, new apps for the catalog, docs and design polish are all welcome.

## Before you start

- **Bugs:** open an issue with the bug template. Include your Ubuntu version, hardware and the relevant `journalctl -u home-server` lines.
- **Features:** open an issue first so we can agree on the shape before you write code.
- **Security issues:** don't open a public issue. See [SECURITY.md](SECURITY.md).

## Project layout

| Folder | What it is | Stack |
|---|---|---|
| `server/` | The core: API, auth, terminal, VNC bridge, AI tool loop, agents | Rust, axum, tokio |
| `web/` | The dashboard, exported as static files and served by the core | Next.js, React, Tailwind, Motion |
| `deploy/` | Install, update, NAS, desktop and tunnel scripts | Bash |
| `landing/` | homeserver.harshit.page | Next.js, Stageshow kit, shaders |

## Local setup

You need Rust (stable), Node.js 20+ and npm. Linux gives you every feature; on macOS the dashboard runs but Linux-only parts (systemd, SMART, journald) return empty data.

```bash
git clone https://github.com/HarshitKumar9030/home-server.git
cd home-server

# Core on :8080
cd server && cp .env.example .env    # set HS_PASSWORD and GEMINI_API_KEY
HS_INSECURE_COOKIE=1 cargo run

# Dashboard on :3000, proxies /api to :8080
cd web && npm install && npm run dev

# Landing page on :3100
cd landing && npm install && npm run dev
```

`HS_INSECURE_COOKIE=1` lets the session cookie work over plain `http://localhost`. Never set it on a real server.

## Making a change

1. Fork the repo and branch from `main`: `fix/terminal-resize`, `feat/app-paperless`.
2. Keep each pull request to one change.
3. Before you push:
   ```bash
   cd server && cargo fmt && cargo clippy && cargo build
   cd web && npx tsc --noEmit && npm run build
   cd landing && npx tsc --noEmit && npm run build   # if you touched it
   ```
4. Test on a real Ubuntu machine or VM when you change `deploy/` scripts, systemd units or anything that runs `sudo`.
5. Open a pull request using the template. Add screenshots for UI changes, in both light and dark themes.

## Conventions

- **Commits:** short, imperative, describing the result: `Add Paperless to the app catalog`.
- **Rust:** one module per area (`apps.rs`, `files.rs`, ...). Return `(StatusCode, String)` errors with a message a person can act on. No `unwrap()` on input from the network.
- **UI:** follow the existing design language: one neutral family, one accent, status colours only for status, sentence case, custom components rather than browser dialogs. Animate with Motion and respect reduced motion.
- **Scripts:** `set -euo pipefail`, safe to re-run, and say what they're doing.
- **Security:** anything that widens `sudo`, exposes a port or touches auth needs a clear note in the pull request.

## Adding an app to the catalog

Apps live in `server/src/apps.rs`. Each one is a Docker Compose definition with a name, a category, ports and a data folder next to it. Keep data in that folder so uninstalling never deletes it, and pin images to a major version where the project publishes one.

## Code of conduct

Be kind and assume good intent. Harassment or personal attacks aren't tolerated, and maintainers may remove comments or contributors that cross that line.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).

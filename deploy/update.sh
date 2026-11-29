#!/usr/bin/env bash
# Update an already-running Home Server in place: pull, rebuild, restart. Keeps server/.env,
# the NAS, apps, browsers and chats. Safe to re-run; it stops at the first error and leaves the
# old binary running.
#
#   ./deploy/update.sh          update to the latest commit on the current branch
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
source "$HOME/.cargo/env" 2>/dev/null || true
log() { echo "[$(date +%H:%M:%S)] $*"; }

log "Fetching updates"
before="$(git rev-parse HEAD)"
git fetch --quiet
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  log "Local changes found; stashing them so the update can apply"
  git stash push --quiet -m "home-server auto-update $(date +%F-%T)"
fi
git merge --ff-only --quiet "@{u}"
after="$(git rev-parse HEAD)"
built="$(cat server/target/release/.home-server-revision 2>/dev/null || true)"
if [ "$after" = "$built" ] && [ "${1:-}" != "--force" ]; then
  log "Already built ${after:0:7}"
  exit 0
fi
log "Building revision ${after:0:7} (previous checkout ${before:0:7})"

log "Building the dashboard"
(cd web && npm ci --no-audit --no-fund --silent && NEXT_TELEMETRY_DISABLED=1 npm run build >/dev/null)

log "Building the Rust core"
(cd server && HS_BUILD_REVISION="$after" cargo build --locked --release --quiet)

log "Restarting"
sudo -n systemctl restart home-server
printf '%s\n' "$after" > server/target/release/.home-server-revision
log "Done. Running ${after:0:7}"

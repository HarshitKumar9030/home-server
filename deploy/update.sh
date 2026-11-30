#!/usr/bin/env bash
# Apply checkout changes without rebuilding or restarting unrelated components.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
source "$HOME/.cargo/env" 2>/dev/null || true
log() { echo "[$(date +%H:%M:%S)] $*"; }

state=server/target/release
mkdir -p "$state"
exec 9>"$state/.home-server-update.lock"
flock -n 9 || { log "An update is already running"; exit 1; }
mark() {
  printf '%s\n' "$after" > "$state/$1.tmp"
  mv -f "$state/$1.tmp" "$state/$1"
}

log "Fetching updates"
git fetch --quiet
git diff --quiet HEAD -- || { log "Commit or stash tracked changes before updating"; exit 1; }
git merge --ff-only --quiet "@{u}"
after="$(git rev-parse HEAD)"
applied="$(cat "$state/.home-server-revision" 2>/dev/null || true)"
web_revision="$(cat "$state/.home-server-web-revision" 2>/dev/null || true)"
core_revision="$(cat "$state/.home-server-core-revision" 2>/dev/null || true)"
web_revision="${web_revision:-$applied}"
core_revision="${core_revision:-$applied}"

changed() {
  local baseline="$1"
  shift
  if [[ -z "$baseline" ]] || ! git cat-file -e "$baseline^{commit}" 2>/dev/null; then
    return 0
  fi
  ! git diff --quiet "$baseline" "$after" -- "$@"
}

if [[ ${1:-} = --force || ! -s web/out/index.html ]] || changed "$web_revision" web; then
  command -v rsync >/dev/null || { log "Install rsync before publishing the dashboard"; exit 1; }
  if [[ ${1:-} = --force || ! -x web/node_modules/.bin/next ]] ||
    changed "$web_revision" web/package.json web/package-lock.json; then
    log "Installing dashboard dependencies"
    (cd web && npm ci --no-audit --no-fund --silent)
  fi
  log "Building the dashboard while the existing dashboard stays online"
  stage="$(mktemp -d "$ROOT/web/.update-export.XXXXXXXX")"
  trap 'rm -rf -- "$stage"' EXIT
  (cd web && HS_WEB_EXPORT_DIR="${stage##*/}" NEXT_TELEMETRY_DISABLED=1 npm run build)
  test -s "$stage/index.html"
  mkdir -p web/out
  # Publish hashed assets first. Keep existing chunks for tabs opened before the update.
  if [[ -d "$stage/_next" ]]; then
    mkdir -p web/out/_next
    rsync -a "$stage/_next/" web/out/_next/
  fi
  rsync -a --delay-updates --exclude=/_next/ "$stage/" web/out/
fi
mark .home-server-web-revision

if [[ ${1:-} = --force || ! -x "$state/home-server" ]] || changed "$core_revision" server; then
  log "Building the Rust core"
  (cd server && HS_BUILD_REVISION="$after" cargo build --locked --release --quiet)
  log "Restarting Home Server to activate the new core"
  sudo -n systemctl restart home-server
  systemctl is-active --quiet home-server
fi
mark .home-server-core-revision
mark .home-server-revision
log "Applied ${after:0:7}"

#!/usr/bin/env bash
# Stop only running catalog Minecraft containers and remember which should start on boot.
set -euo pipefail
umask 077
state_dir="$HOME/.local/share/home-server"
state="$state_dir/running-games"
case "${1:-}" in
  stop)
    ids="$(docker ps --filter label=com.docker.compose.project=hs-minecraft --format '{{.ID}}')"
    bedrock="$(docker ps --filter label=com.docker.compose.project=hs-minecraft-bedrock --format '{{.ID}}')"
    containers=()
    while IFS= read -r id; do
      if [[ "$id" =~ ^[0-9a-f]{12,64}$ ]]; then containers+=("$id"); fi
    done <<< "$ids"$'\n'"$bedrock"
    if [ "${#containers[@]}" -eq 0 ]; then exit 0; fi
    mkdir -p "$state_dir"
    tmp="$(mktemp "$state_dir/.running-games.XXXXXX")"
    trap 'rm -f "$tmp"' EXIT
    { cat "$state" 2>/dev/null || true; printf '%s\n' "${containers[@]}"; } | sort -u > "$tmp"
    mv "$tmp" "$state"
    docker stop --time 60 "${containers[@]}"
    ;;
  start)
    if [ ! -f "$state" ]; then exit 0; fi
    # Only restore containers still belonging to these two catalog projects.
    available="$(docker ps -a --filter label=com.docker.compose.project=hs-minecraft --format '{{.ID}}')"
    bedrock="$(docker ps -a --filter label=com.docker.compose.project=hs-minecraft-bedrock --format '{{.ID}}')"
    restore="$(comm -12 <(sort -u "$state") <(printf '%s\n%s\n' "$available" "$bedrock" | sed '/^$/d' | sort -u))"
    containers=()
    while IFS= read -r id; do
      if [[ "$id" =~ ^[0-9a-f]{12,64}$ ]]; then containers+=("$id"); fi
    done <<< "$restore"
    if [ "${#containers[@]}" -gt 0 ]; then docker start "${containers[@]}"; fi
    rm -f "$state"
    ;;
  *) exit 2 ;;
esac

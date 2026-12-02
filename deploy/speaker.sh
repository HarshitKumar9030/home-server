#!/usr/bin/env bash
# Install the optional local speech engine for the Home Server user on Ubuntu.
set -euo pipefail
if [[ "$(id -u)" -eq 0 ]]; then
  echo "Run this as the same regular user that runs Home Server." >&2
  exit 1
fi

if [[ $# -gt 1 || ( $# -eq 1 && "$1" != --headless ) ]]; then
  echo "Usage: $0 [--headless]" >&2
  exit 1
fi

assets="$HOME/.local/share/home-server/speaker"
mkdir -p "$assets"
exec 9>"$assets/install.lock"
flock -n 9 || { echo "Speaker setup is already running." >&2; exit 1; }
sudo apt-get update
sudo apt-get install -y python3-venv unzip curl pulseaudio-utils espeak-ng
python3 -m venv "$assets/venv"
"$assets/venv/bin/python" -m pip install 'vosk==0.3.45'

if [[ ! -s "$assets/model/am/final.mdl" ]]; then
  stage="$(mktemp -d "$assets/.model.XXXXXXXX")"
  trap 'rm -r -- "$stage"' EXIT
  curl --fail --show-error --location --retry 2 \
    https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip -o "$stage/model.zip"
  unzip -q "$stage/model.zip" -d "$stage"
  if [[ -e "$assets/model" ]]; then
    echo "Move the incomplete $assets/model directory aside and rerun setup." >&2
    exit 1
  fi
  mv "$stage/vosk-model-small-en-us-0.15" "$assets/model"
fi

if [[ "${1:-}" == --headless ]]; then
  # Avoid replacing a running PulseAudio server with PipeWire.
  if LC_ALL=C pactl info 2>/dev/null | grep -q '^Server Name: pulseaudio'; then
    echo "PulseAudio is already running. Use the existing audio session or migrate it to PipeWire before using --headless." >&2
    exit 1
  fi
  sudo apt-get install -y pipewire-pulse wireplumber libspa-0.2-bluetooth
  sudo loginctl enable-linger "$(id -un)"
  # Attached devices must be accessible even when no desktop session owns their ACLs.
  if ! id -nG | tr ' ' '\n' | grep -qx audio; then
    sudo usermod -aG audio "$(id -un)"
    echo "Reboot when convenient so the Home Server and audio services pick up the audio group."
  fi
  config="${XDG_CONFIG_HOME:-$HOME/.config}/wireplumber"
  version="$(wireplumber --version | awk '/Compiled with libwireplumber/ { print $NF; exit }')"
  if [[ "$version" == 0.4.* ]]; then
    mkdir -p "$config/bluetooth.lua.d"
    printf '%s\n' 'bluez_monitor.properties["with-logind"] = false' \
      > "$config/bluetooth.lua.d/90-home-server-headless.lua"
  else
    mkdir -p "$config/wireplumber.conf.d"
    printf '%s\n' 'wireplumber.profiles = { main = { monitor.bluez.seat-monitoring = disabled } }' \
      > "$config/wireplumber.conf.d/90-home-server-headless.conf"
  fi
  systemctl --user enable --now pipewire-pulse.socket wireplumber.service
  systemctl --user restart wireplumber.service
fi

touch "$assets/ready"
if pactl info >/dev/null 2>&1; then
  echo "Inputs:"; pactl list short sources
  echo "Outputs:"; pactl list short sinks
else
  echo "No audio server is reachable. Start the Home Server user's PipeWire or PulseAudio session." >&2
fi
echo "Open Home Server → Voice → Server speaker to select the devices and enable listening."

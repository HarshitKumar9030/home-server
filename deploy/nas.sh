#!/usr/bin/env bash
# NAS setup: a shared folder on your LAN (and over Tailscale) via Samba, SMART disk
# monitoring, and optional mounting of an external/extra drive as the NAS root.
#
#   ./deploy/nas.sh                 share /srv/nas
#   ./deploy/nas.sh /dev/sdb1       mount that partition at /srv/nas (by UUID, in fstab) and share it
set -euo pipefail
NAS=/srv/nas
USER_NAME="$(id -un)"
DEV="${1:-}"

sudo apt-get install -y samba smartmontools wsdd2 2>/dev/null || sudo apt-get install -y samba smartmontools

sudo mkdir -p "$NAS"
if [ -n "$DEV" ]; then
  UUID="$(sudo blkid -s UUID -o value "$DEV")"
  FS="$(sudo blkid -s TYPE -o value "$DEV")"
  [ -n "$UUID" ] || { echo "No filesystem on $DEV. Format it first (this erases it): sudo mkfs.ext4 $DEV"; exit 1; }
  grep -q "$UUID" /etc/fstab || echo "UUID=$UUID $NAS $FS defaults,nofail,noatime 0 2" | sudo tee -a /etc/fstab
  sudo systemctl daemon-reload
  sudo mount "$NAS" || sudo mount -a
fi
sudo chown "$USER_NAME:$USER_NAME" "$NAS"
mkdir -p "$NAS"/{Media,Documents,Photos,Backups}

if ! grep -q "^\[nas\]" /etc/samba/smb.conf; then
  sudo tee -a /etc/samba/smb.conf >/dev/null <<EOF

[nas]
   comment = Home Server NAS
   path = $NAS
   browseable = yes
   read only = no
   valid users = $USER_NAME
   create mask = 0664
   directory mask = 0775
   veto files = /.trash/
   vfs objects = fruit streams_xattr
   fruit:metadata = stream
   fruit:time machine = yes
EOF
fi

echo "Set the password you'll use to connect to the share (user: $USER_NAME):"
sudo smbpasswd -a "$USER_NAME"
sudo systemctl enable --now smbd nmbd
sudo systemctl enable --now wsdd2 2>/dev/null || true

# Let the dashboard read SMART health and control services without a password prompt.
sudo tee /etc/sudoers.d/home-server >/dev/null <<EOF
$USER_NAME ALL=(root) NOPASSWD: /usr/sbin/smartctl -H *, /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl restart *, /usr/bin/systemctl reboot, /usr/bin/systemctl poweroff, /usr/sbin/shutdown, /usr/bin/cloudflared service install *, /usr/bin/cloudflared service uninstall, /usr/bin/tailscale funnel *, /usr/bin/tailscale serve *
EOF
sudo chmod 440 /etc/sudoers.d/home-server
sudo visudo -cf /etc/sudoers.d/home-server

IP="$(hostname -I | awk '{print $1}')"
echo
echo "NAS ready."
echo "  macOS / Linux:  smb://$IP/nas"
echo "  Windows:        \\\\$IP\\nas"
echo "  Over Tailscale: same, with the Tailscale IP"

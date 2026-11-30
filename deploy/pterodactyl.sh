#!/usr/bin/env bash
# Run as root on the Ubuntu Home Server host.
set -euo pipefail
umask 077
[[ $EUID == 0 ]] || { echo "Run with sudo." >&2; exit 1; }
dir=/srv/pterodactyl-home-server
project=hs-pterodactyl
panel=http://127.0.0.1:9080
container=hs-pterodactyl-panel-1
script_dir="$(cd "$(dirname "$0")" && pwd)"
cd /
case "${1:-}" in
  panel)
    install -d -m 700 "$dir"
    cd "$dir"
    if [[ ! -e compose.yaml ]]; then
      [[ ! -e .env && ! -e panel-var ]] || { echo "Existing setup files require review." >&2; exit 1; }
      install -d -m 700 -o 100 -g 101 panel-var
      printf 'DB_PASSWORD=%s\nDB_ROOT_PASSWORD=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
      printf 'APP_KEY=base64:%s\nHASHIDS_SALT=%s\n' "$(openssl rand -base64 32)" "$(openssl rand -hex 16)" > panel-var/.env
      chown 100:101 panel-var/.env
      printf '[client]\nssl=0\n' > mariadb-client.cnf
      chmod 644 mariadb-client.cnf
      cat > compose.yaml <<'YAML'
services:
  database:
    image: mariadb:10.11
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: panel
      MARIADB_USER: pterodactyl
      MARIADB_PASSWORD: ${DB_PASSWORD}
      MARIADB_ROOT_PASSWORD: ${DB_ROOT_PASSWORD}
    volumes:
      - database:/var/lib/mysql
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      interval: 5s
      timeout: 5s
      retries: 24
  cache:
    image: redis:7-alpine
    restart: unless-stopped
  panel:
    image: ghcr.io/pterodactyl/panel:v1.15.2
    restart: unless-stopped
    depends_on:
      database:
        condition: service_healthy
      cache:
        condition: service_started
    ports:
      - "127.0.0.1:9080:80"
    environment:
      APP_URL: http://127.0.0.1:9080
      APP_ENV: production
      APP_DEBUG: "false"
      DB_HOST: database
      DB_PORT: "3306"
      DB_DATABASE: panel
      DB_USERNAME: pterodactyl
      DB_PASSWORD: ${DB_PASSWORD}
      REDIS_HOST: cache
      CACHE_DRIVER: redis
      SESSION_DRIVER: redis
      QUEUE_DRIVER: redis
      MAIL_MAILER: log
    volumes:
      - ./panel-var:/app/var
      - ./mariadb-client.cnf:/etc/my.cnf.d/panel-local.cnf:ro
      - panel-logs:/app/storage/logs
volumes:
  database:
  panel-logs:
YAML
    fi
    docker compose -p "$project" up -d
    curl --fail --silent --show-error --retry 15 --retry-all-errors --retry-delay 2 "$panel/auth/login" >/dev/null
    echo "Panel is ready. Run $0 admin to create the first administrator."
    ;;
  admin)
    docker exec -it "$container" php artisan p:user:make
    ;;
  wings)
    [[ $(uname -m) == x86_64 ]] || { echo "This Wings installer supports x86_64." >&2; exit 1; }
    temp=$(mktemp)
    trap 'rm -f "$temp"' EXIT
    curl -fsSL --retry 2 -o "$temp" https://github.com/pterodactyl/wings/releases/download/v1.13.5/wings_linux_amd64
    printf '%s  %s\n' 231134aa6d5aa02aac4f6384b50c76860637858cbc056268b9f96ac42f7f5393 "$temp" | sha256sum -c -
    install -m 755 "$temp" /usr/local/bin/wings
    install -d -m 700 /etc/pterodactyl
    if [[ ! -e /etc/systemd/system/wings.service ]]; then
      cat > /etc/systemd/system/wings.service <<'UNIT'
[Unit]
Description=Pterodactyl Wings Daemon
After=docker.service network-online.target
Requires=docker.service
Wants=network-online.target
ConditionPathExists=/etc/pterodactyl/config.yml

[Service]
WorkingDirectory=/etc/pterodactyl
ExecStart=/usr/local/bin/wings
Restart=on-failure
RestartSec=5
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
UNIT
      chmod 644 /etc/systemd/system/wings.service
    fi
    systemctl daemon-reload
    systemctl enable wings
    echo "Register a node in the Panel and install its configuration before starting Wings."
    ;;
  minecraft-fix)
    config=/etc/pterodactyl/config.yml
    test -f "$config"
    docker network inspect pterodactyl_nw >/dev/null
    docker run --rm --network pterodactyl_nw ghcr.io/pterodactyl/installers:alpine \
      curl -fsS --max-time 15 -o /dev/null https://launchermeta.mojang.com/mc/game/version_manifest.json
    docker manifest inspect ghcr.io/pterodactyl/yolks:java_25 >/dev/null
    docker exec "$container" php -r '
      require "vendor/autoload.php";
      $app = require "bootstrap/app.php";
      $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
      $egg = Pterodactyl\Models\Egg::where("name", "Vanilla Minecraft")->firstOrFail();
      $images = ["Java 25" => "ghcr.io/pterodactyl/yolks:java_25"] + $egg->docker_images;
      if ($egg->docker_images !== $images) {
          $egg->docker_images = $images;
          $egg->saveOrFail();
      }
    '
    # Only replace the known Wings defaults. Preserve custom DNS settings.
    if grep -A2 '^    dns:$' "$config" | grep -q '^    - 1\.0\.0\.1$' &&
       grep -A1 '^    dns:$' "$config" | grep -q '^    - 1\.1\.1\.1$'; then
      cp -a -- "$config" "$config.pre-installer-dns.$(date +%s)"
      sed -i '/^    dns:$/ { N; N; s/^    dns:\n    - 1\.1\.1\.1\n    - 1\.0\.0\.1$/    dns: []/; }' "$config"
      systemctl restart wings
      systemctl is-active --quiet wings
    fi
    echo "Vanilla Minecraft now offers Java 25. Check the Wings log if installation still fails."
    ;;
  console-funnel)
    # Place the console behind the existing HTTPS Panel origin. Wings keeps its
    # private address for server-side API calls and still validates console tokens.
    dns=$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
    [[ $dns =~ ^[a-zA-Z0-9.-]+\.ts\.net$ ]] || exit 1
    wings_address="${2:?Pass the private Wings address shown in the Panel node settings}"
    python3 -c 'import ipaddress,sys
ip, port = sys.argv[1].split(":")
assert ipaddress.IPv4Address(ip).is_private and ipaddress.IPv4Address(ip) in ipaddress.IPv4Network("172.16.0.0/12")
assert port.isascii() and port.isdecimal() and 1 <= int(port) <= 65535
' "$wings_address"
    curl -fsS --max-time 5 "$panel/auth/login" >/dev/null
    status=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://$wings_address/api/system")
    [[ $status == 401 || $status == 403 ]] || { echo "Expected an authenticated Wings endpoint, got HTTP $status" >&2; exit 1; }
    command -v nginx >/dev/null || { echo "Install nginx before setting up the console proxy." >&2; exit 1; }
    conf=/etc/nginx/conf.d/hs-pterodactyl-console.conf
    backup=$(mktemp)
    if [[ -f $conf ]]; then cp "$conf" "$backup"; fi
    sed -e "s/PANEL_HOST/$dns:8443/g" -e "s/WINGS_ADDRESS/$wings_address/g" \
      "$script_dir/pterodactyl/console.nginx" > "$conf"
    if ! nginx -t || ! systemctl reload nginx; then
      if [[ -s $backup ]]; then cp "$backup" "$conf"; else unlink "$conf"; fi
      unlink "$backup"
      exit 1
    fi
    unlink "$backup"
    curl -fsS --max-time 5 http://127.0.0.1:9081/auth/login >/dev/null
    tailscale funnel --bg --https=8443 http://127.0.0.1:9081
    ;;
  serve)
    dns=$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
    [[ $dns =~ ^[a-zA-Z0-9.-]+\.ts\.net$ ]] || exit 1
    curl -fsS "$panel/auth/login" >/dev/null
    tailscale serve --bg --https=9080 "$panel"
    install -d -m 755 /etc/systemd/system/home-server.service.d
    printf '[Service]\nEnvironment=HS_PTERODACTYL_BROWSER_URL=https://%s:9080/\n' "$dns" > /etc/systemd/system/home-server.service.d/pterodactyl-browser.conf
    systemctl daemon-reload
    systemd-run --on-active=3s /bin/systemctl restart home-server.service
    printf 'Private panel URL: https://%s:9080/\n' "$dns"
    ;;
  *) echo "Usage: $0 {panel|admin|wings|minecraft-fix|console-funnel|serve}" >&2; exit 2 ;;
esac

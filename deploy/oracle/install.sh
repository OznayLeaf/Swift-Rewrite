#!/usr/bin/env bash
#
# First-time install of the Swift web gateway on an Oracle Cloud Always Free
# Ampere A1 instance (ARM64 Ubuntu 22.04/24.04).
#
# Usage, from the repository root:
#   sudo GATEWAY_DOMAIN=gateway.example.com \
#        GATEWAY_APP_ORIGIN=https://swift.pages.dev \
#        bash deploy/oracle/install.sh
#
# The script installs Node LTS and Caddy, copies `server/` and `shared/`, creates
# a system user, generates the token secret once, validates the Caddyfile, and
# starts systemd units. It does not open the Oracle security list or create DNS:
# do those in the console first, and point the A record at this instance.
#
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
    echo "Run as root (sudo)." >&2
    exit 1
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOMAIN="${GATEWAY_DOMAIN:-}"
APP_ORIGIN="${GATEWAY_APP_ORIGIN:-https://swift.pages.dev}"

if [[ -z "${DOMAIN}" ]]; then
    read -r -p "Public DNS name for the gateway (e.g. gateway.example.com): " DOMAIN
fi
if [[ -z "${DOMAIN}" || "${DOMAIN}" != *.* ]]; then
    echo "GATEWAY_DOMAIN must be a DNS name." >&2
    exit 1
fi

echo "==> Installing base packages"
apt-get update
apt-get install -y ca-certificates curl gnupg rsync openssl debian-keyring debian-archive-keyring apt-transport-https

echo "==> Node.js LTS"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
fi
node --version

echo "==> Caddy"
if ! command -v caddy >/dev/null 2>&1; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
        | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
        > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update
    apt-get install -y caddy
fi
caddy version

echo "==> Service user and directories"
if ! id -u swift >/dev/null 2>&1; then
    useradd --system --home-dir /opt/swift-gateway --shell /usr/sbin/nologin swift
fi
install -d -o swift -g swift /opt/swift-gateway /opt/swift-gateway/docs
install -d -m 0750 /etc/swift-gateway

echo "==> Copying the gateway"
rsync -a --delete "${REPO_DIR}/server/" /opt/swift-gateway/server/
rsync -a --delete "${REPO_DIR}/shared/" /opt/swift-gateway/shared/
install -m 0644 "${REPO_DIR}/docs/gateway.md" /opt/swift-gateway/docs/gateway.md
chown -R swift:swift /opt/swift-gateway

echo "==> Configuration"
if [[ ! -f /etc/swift-gateway/gateway.env ]]; then
    SECRET="$(openssl rand -hex 32)"
    sed \
        -e "s|gateway.example.com|${DOMAIN}|g" \
        -e "s|https://swift.pages.dev|${APP_ORIGIN}|g" \
        -e "s|replace-with-openssl-rand-hex-32|${SECRET}|" \
        "${REPO_DIR}/deploy/oracle/gateway.env.example" > /etc/swift-gateway/gateway.env
    chmod 0600 /etc/swift-gateway/gateway.env
    echo "    generated /etc/swift-gateway/gateway.env (secret written once)"
else
    echo "    keeping existing /etc/swift-gateway/gateway.env"
fi

sed "s|gateway.example.com|${DOMAIN}|g" "${REPO_DIR}/deploy/oracle/Caddyfile" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile

echo "==> systemd"
install -m 0644 "${REPO_DIR}/deploy/oracle/swift-gateway.service" /etc/systemd/system/swift-gateway.service
systemctl daemon-reload
systemctl enable --now swift-gateway
systemctl enable --now caddy
systemctl reload caddy || systemctl restart caddy

echo "==> Health check"
sleep 2
curl -fsS "http://127.0.0.1:8787/health"
echo

cat <<EOF

Gateway installed.

  1. Open ports 80 and 443 in the Oracle VCN security list (and any host firewall).
  2. Point ${DOMAIN} at this instance's public IPv4 address (A record).
  3. Wait for Caddy to obtain the certificate, then check:
       curl -fsS https://${DOMAIN}/health
  4. Build the web app with the gateway:
       EXPO_PUBLIC_SWIFT_GATEWAY_URL=https://${DOMAIN} npx expo export --platform web
  5. Read /opt/swift-gateway/docs/gateway.md for update, logs and bandwidth.

This script cannot verify DNS, the security list, or issuance for your domain.
EOF

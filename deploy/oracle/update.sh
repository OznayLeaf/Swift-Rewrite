#!/usr/bin/env bash
#
# Update an installed gateway from the current repository checkout. Keeps the
# existing environment file (and therefore the token secret). Run from the repo
# after `git pull`:
#
#   sudo bash deploy/oracle/update.sh
#
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
    echo "Run as root (sudo)." >&2
    exit 1
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "==> Copying server and shared allowlist"
rsync -a --delete "${REPO_DIR}/server/" /opt/swift-gateway/server/
rsync -a --delete "${REPO_DIR}/shared/" /opt/swift-gateway/shared/
install -d -o swift -g swift /opt/swift-gateway/docs
install -m 0644 "${REPO_DIR}/docs/gateway.md" /opt/swift-gateway/docs/gateway.md
chown -R swift:swift /opt/swift-gateway

echo "==> Validating Caddyfile (domain is kept from the installed file)"
caddy validate --config /etc/caddy/Caddyfile

echo "==> Restarting gateway"
systemctl restart swift-gateway
systemctl reload caddy || systemctl restart caddy

echo "==> Health check"
sleep 2
curl -fsS "http://127.0.0.1:8787/health"
echo
echo "Updated. Existing media tokens remain valid because the secret was kept;"
echo "tokens issued before a secret rotation would not be."

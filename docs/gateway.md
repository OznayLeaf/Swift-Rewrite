# Web gateway

The gateway is one small Node.js service that lets the **web build** use a few
providers a browser cannot reach by itself. It runs no provider logic: the
CinePro core, ranking and player stay in the browser. Android never uses it.

- **Discovery proxy** — reads a provider API/embed page that sends no
  `Access-Control-Allow-Origin`.
- **Signed media relay** — fetches a stream that requires a `Referer` or
  `User-Agent` a page cannot set, and rewrites HLS child URLs so they stay
  behind the relay.
- **Nothing else** — no database, no accounts, no stored media, no third-party
  relay, no Cloudflare Worker.

`architecture.md` 16.9 is the design; this file is how to run and deploy it.
The provider allowlist is `shared/gateway-providers.json`, read by both the
server and the app.

## Local development

Requirements: Node 22 or newer (the repo already uses Node 24).

```bash
# terminal 1 — gateway on http://127.0.0.1:8787
cd server
GATEWAY_PUBLIC_ORIGIN=http://127.0.0.1:8787 \
GATEWAY_CLIENT_ORIGINS=http://localhost:8081 \
GATEWAY_TOKEN_SECRET=dev-secret-0123456789-0123456789 \
npm start
```

Or from the repo root: `npm run server`.

```bash
# terminal 2 — the web app points at it
EXPO_PUBLIC_SWIFT_GATEWAY_URL=http://127.0.0.1:8787 npx expo start --web
```

The token secret is required for production; in development it may be omitted
and a fixed dev secret is used with a warning. Tokens die when the process
restarts in that case.

Check it:

```bash
curl -s http://127.0.0.1:8787/health
curl -s http://127.0.0.1:8787/metrics
```

### Tests

```bash
npm run test:server        # node:test, no network, fake upstreams
npm test                   # Jest, including __tests__/gateway.test.ts
npm run typecheck
npm run lint
```

The server tests use injected fake `fetch` implementations and a fake DNS
resolver. They do not prove real provider playback; see the final report and
`NOTES.md` for measured playing sources.

## Frontend configuration

The URL is a **build-time** environment variable, not a hard-coded constant:

```bash
EXPO_PUBLIC_SWIFT_GATEWAY_URL=https://gateway.example.com npx expo export --platform web
```

- Expo/Metro inlines every `EXPO_PUBLIC_*` value at build time. Change it and
  rebuild; editing a deployed file does nothing.
- On Cloudflare Pages, add `EXPO_PUBLIC_SWIFT_GATEWAY_URL` as a build
  environment variable for the project.
- Android ignores the variable. With no value the app is exactly what it was
  before the gateway: direct networking, the measured provider allowlist, and
  the honest "not available in this browser" card.
- If the gateway is configured but unreachable, discovery fails like any other
  provider failure. It is not cached as a success and the UI does not pretend a
  source exists.

The app never holds `GATEWAY_TOKEN_SECRET` or any Oracle credential. It only
knows the public origin.

## Provider allowlist

Edit `shared/gateway-providers.json` only after measuring the provider:

```json
{
  "id": "ref-example",
  "webEnabled": true,
  "relayMedia": true,
  "directMedia": false,
  "discoveryHosts": ["api.example"],
  "mediaHosts": ["cdn.example"],
  "requestHeaders": { "Referer": "https://example/" },
  "mediaHeaders": { "Referer": "https://example/" }
}
```

- `webEnabled` is the gate. A provider not in this file is untouched.
- `discoveryHosts` is exhaustive; a redirect to any other host is refused.
- `mediaHosts` is exhaustive for the relay and every rewritten child URL.
- `relayMedia`/`directMedia` are mutually exclusive in practice: VixSrc is
  direct because its CDN already sends `ACAO=*`.
- Hosts are exact names or `*.example` patterns. No wildcard-all.

Both sides validate the file: the server refuses to boot on a malformed entry,
and the client only enables `webEnabled` providers.

## Oracle Cloud Always Free

Target shape: **Ampere A1 Flex, ARM64, Ubuntu 24.04**, within Always Free
(up to 2 OCPU / 12 GB RAM / 200 GB block storage / 10 TB egress per month). The
gateway is a single process; 1 OCPU and 1 GB is enough. Keep the boot volume
small.

1. Create the instance in the Oracle console (or with `oci compute instance
   launch`). Choose a public IPv4 address. If you reserve one, attach it.
2. In the VCN security list / NSG, allow ingress TCP **80** and **443** from
   `0.0.0.0/0` (and IPv6 if you use it). Keep SSH (22) restricted to your own
   address. Do not open the gateway's `8787`; it listens on loopback.
3. Point a DNS A record (and AAAA if applicable) at the public IP. Caddy needs
   the name to resolve before it can issue a certificate. **HTTPS requires a
   real domain; an IP-only URL cannot get a trusted certificate.**
4. SSH in and install from a checkout:

```bash
git clone https://github.com/OznayLeaf/Swift-Rewrite.git /opt/src/swift
cd /opt/src/swift
sudo GATEWAY_DOMAIN=gateway.example.com \
     GATEWAY_APP_ORIGIN=https://swift.pages.dev \
     bash deploy/oracle/install.sh
```

The script installs Node 22 LTS and Caddy, creates the `swift` user, copies
`server/` and `shared/`, writes `/etc/swift-gateway/gateway.env` with a random
secret **once**, installs the systemd unit, validates Caddy and starts both.
It does **not** create DNS records or change the Oracle security list, and it
cannot claim HTTPS succeeded; verify it yourself.

```bash
curl -fsS https://gateway.example.com/health
sudo systemctl status swift-gateway caddy
```

### Updating

```bash
cd /opt/src/swift
sudo git pull
sudo bash deploy/oracle/update.sh
```

The update keeps the environment file and the token secret. Outstanding media
links stay valid until their expiry.

### Logs, restart, recovery

```bash
sudo journalctl -u swift-gateway -f          # structured JSON, no URLs/tokens
sudo systemctl restart swift-gateway
sudo systemctl reload caddy
curl -fsS https://gateway.example.com/health
```

Caddy access logging is disabled in the supplied Caddyfile because a
`/media?t=...` query contains a signed token. If you enable it, redact the `t`
parameter first. The gateway's own logs never contain a full URL, token,
cookie or request body; they log the provider, token id, host and status.

On restart, in-memory rate-limit counters reset and all outstanding signed
media URLs become invalid (the process keeps the same secret, so they remain
valid until their own expiry; only a **secret rotation** invalidates them
early). A restart during playback makes that source fail; the player moves to
the next ranked source.

### Changing the public origin

1. Update `GATEWAY_PUBLIC_ORIGIN` in `/etc/swift-gateway/gateway.env`.
2. Change the site address in `/etc/caddy/Caddyfile` (or rerun install with a
   new `GATEWAY_DOMAIN`; it keeps the env file).
3. Update DNS, reload Caddy, restart the gateway.
4. Rebuild the web app with the new `EXPO_PUBLIC_SWIFT_GATEWAY_URL`.

Old signed URLs point at the old origin; they expire on their own.

## Bandwidth

The gateway is designed to spend egress only when the browser cannot avoid it.

- **Direct media wins.** CastleTV and VixSrc streams are played by the browser
  from the CDN; only discovery is proxied (VixSrc's stream half is untouched).
- **Relay only the measured need.** OneTouchTV and VidLink media pass through
  because the origin requires headers a browser cannot send.
- **Stream, do not buffer.** Segments are piped chunk by chunk; `Range` and
  `206` pass through; only playlists (bounded to 4 MB) are read whole for
  rewriting.
- **No media cache.** Responses use `Cache-Control: no-store`; the player's own
  buffer is the cache.
- **Small, bounded discovery.** Bodies are limited and timeouts abort.
- **Counter visibility.** `GET /metrics` exposes totals for bytes in/out,
  discovery, media, rewritten playlists, denials and rate limits; Oracle's
  console shows instance egress against the 10 TB free allowance.

If egress approaches the allowance, remove a relay provider from
`shared/gateway-providers.json` rather than raising limits blindly. Direct
providers cost the instance nothing.

## Security checklist

- `GATEWAY_TOKEN_SECRET` is 32+ random characters, only in
  `/etc/swift-gateway/gateway.env` (`chmod 600`), never in git or the bundle.
- `GATEWAY_CLIENT_ORIGINS` lists only your real web origins. CORS never uses a
  wildcard and never allows credentials.
- The service binds `127.0.0.1`; only Caddy exposes 443.
- The OS is updated (`unattended-upgrades` is worth enabling) and the Oracle
  security list does not expose 8787.
- Media and discovery hosts remain exact allowlists; do not add a `*` pattern.
- Review `journalctl` for repeated `target_not_allowed` or `rate_limited`
  events; they are the signal that a provider changed hosts or a client is
  misbehaving.

## What it deliberately does not do

- It does not bypass Cloudflare challenges, DRM, account gates or access
  controls. A host that answers 403 to the measured request still answers 403.
- It does not make MKV, DASH, HEVC-without-a-decoder or a dead CDN playable in
  a browser.
- It does not run provider JavaScript, an iframe, a WebView or an extension.
- It is not HA: one process, in-memory limits, no queue or database. A restart
  is the recovery mechanism.
- It does not hide itself. The README, architecture and this file name it, and
  the app only enables it when the build explicitly configures it.

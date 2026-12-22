# CinePro Integration Report — 24 playback sources (2026-12-16/17)

Mission: expand Swift's custom CinePro implementation so as many of the 24
listed sources as possible yield **actual media URLs played through Swift's
own player** — no third-party iframe players, no external player pages, no
ads. At least three **additional** sources had to work on React Native Web
with Android preserved. All evidence below was measured live on this
machine (Node extraction, headless Chromium through Swift's own player
harness, unit tests). Signed stream URLs are never printed.

## Verdict up front

Three additional sources now play on **Web through Swift's custom player**:

| Source                        | Web path                                                      | Evidence                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **VidRock** (`ref-vidrock`)   | Direct in browser (CORS-open discovery, CORS-open signed HLS) | Played unseeded in Chromium 2/3 probe titles (`scripts/playback-web.mjs chromium`, 2026-12-16); the third title (Fight Club) plays through the proxy's Referer-locked CDN route. **Update 2026-12-17:** after the validator + TS-audio fixes (D57), Spider-Man: Brand New Day and The Odyssey also play **720p direct** (previously 480p), with the English audio PID kept by the web loader filter |
| **TwoEmbed** (`ref-twoembed`) | Via the scoped media proxy (`worker/`)                        | Played in Chromium through Swift's player harness, first frame 3989 ms (`scripts/playback-proxy.mjs`)                                                                                                                                                                                                                                                                                               |
| **Videm** (`ref-videm`)       | Via the scoped media proxy (`worker/`)                        | Played in Chromium, first frame 2915 ms (same run)                                                                                                                                                                                                                                                                                                                                                  |

Android: the same adapters extract live in Node and through the rebuilt
portable bundle (`scripts/cinepro-live.mjs`); on-device playback status is
recorded in §6. No Android functionality was removed; the full Jest suite
(432 tests), typecheck and lint pass, and both Metro exports build.

## 1. The 24-source table

`Extraction` = Swift obtains a direct media URL itself. `Direct media
playback` = that URL plays through Swift's player (not the source's iframe).

| #   | Source       | Extraction                                                | Android                                            | Web                                    | Direct media playback                           |
| --- | ------------ | --------------------------------------------------------- | -------------------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| 1   | Vidplay      | No — documented only                                      | Blocked (CF 403, rotating keys)                    | Blocked                                | No                                              |
| 2   | TwoEmbed     | **Yes** (buzz engine, vidsrc.buzz)                        | Yes — Node/bundle verified                         | **Yes via proxy**; direct CORS-blocked | **Yes**                                         |
| 3   | MoviesAPI    | No — service gone                                         | No (DNS dead)                                      | No                                     | No                                              |
| 4   | Vidrock      | **Yes** (new contract, `ref-vidrock`)                     | Yes — Node/bundle verified                         | **Yes direct** (2/3 titles) + proxy    | **Yes**                                         |
| 5   | Vidzee       | No — origin-locked + WASM payload                         | Mechanism found; not portable (Hermes has no WASM) | Blocked (ACAO = its own player only)   | No (own player only)                            |
| 6   | Vidnest      | Existing CinePro provider, stale                          | No (origin 523 down)                               | No                                     | No                                              |
| 7   | PrimeSrc     | Partial — server list live, link endpoint Turnstile-gated | List ✓, links ✗ (0 live)                           | Blocked (no ACAO)                      | No live (chain implemented)                     |
| 8   | Vidflix      | No — domain parked for sale                               | No                                                 | No                                     | No                                              |
| 9   | Videm        | **Yes** (buzz engine, videm.cc)                           | Yes — Node/bundle verified                         | **Yes via proxy**; direct CORS-blocked | **Yes**                                         |
| 10  | VidLove      | No — domain does not resolve                              | No                                                 | No                                     | No                                              |
| 11  | Embedbandit  | No — WASM token derivation                                | Blocked (WASM token; no ACAO discovery)            | Blocked                                | No (media itself is ACAO `*` once an id exists) |
| 12  | Rabbitstream | No — domain parked                                        | No live host / no TMDB mapping                     | No                                     | No                                              |
| 13  | MegaCloud    | No — domain now a gambling site                           | No live host / no TMDB mapping                     | No                                     | No                                              |
| 14  | DoodStream   | Implemented (pass_md5)                                    | Unit-verified; live gated upstream                 | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 15  | Filemoon     | Implemented (/api/videos AES-GCM)                         | Unit-verified (incl. crypto fixture)               | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 16  | StreamWish   | Implemented (iframe + packed)                             | Unit-verified                                      | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 17  | Streamtape   | Implemented (robotlink)                                   | Unit-verified                                      | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 18  | VOE          | Implemented (LUT scramble)                                | Unit-verified (decode fixture)                     | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 19  | MixDrop      | Implemented (packed MDCore.wurl)                          | Unit-verified                                      | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 20  | Uqload       | Implemented (sources array)                               | Unit-verified                                      | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 21  | Supervideo   | Implemented (packed file:)                                | Unit-verified                                      | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 22  | StreamHub    | Not identified as a live embed service                    | —                                                  | —                                      | No                                              |
| 23  | Fastream     | Implemented (packed file:)                                | Unit-verified                                      | Same + no ACAO                         | Via PrimeSrc chain when link resolves*          |
| 24  | Upzone       | No — domain parked, no live service found                 | No                                                 | No                                     | No                                              |

\* The file hosts (14–21, 23) are not TMDB-keyed: PrimeSrc supplies their
embed URLs per title. Their extractors are implemented and fixture-tested
against the live page shapes, but PrimeSrc's link endpoint (see §3.3) did
not yield a live link from a fetch client during this investigation, so no
live end-to-end playback through that chain is claimed.

## 2. Architecture as found (Phase 1)

- `core/out/swift-core.js` (built by `core/build.mjs`) bundles CinePro's 17
  vendored providers (pinned `98ba005…`) plus Swift's own reference adapters
  (`core/adapters/`, wrapped by `core/providers/reference.js` as `ref-*`).
  `createProxyUrl` is a shim: it returns the URL untouched and records
  required headers in a registry the runtime attaches to each source
  (§16.5) — Android sends them via `react-native-video`, the browser cannot.
- `src/engine/runtime.ts` fans out to allowlisted providers, normalises,
  verifies leading candidates (`verify.ts`/`validator.ts`), ranks, and hands
  `StreamSource[]` to the session. Web suitability is gated twice:
  `src/player/web-adapters.generated.ts` (only adapters _measured_ playing
  unseeded in a browser — D24) and per-source `webPlayable` (https HLS/MP4,
  no Referer/Origin/Cookie header).
- Before this work the web gate contained exactly one adapter:
  `ref-castletv`. All 17 CinePro providers measured 0 sources (Node
  baseline also 0 — upstream health, NOTES §4.6).
- `architecture.md` §16.2 forbids any backend/proxy. The mission's Phase 4
  explicitly re-opens a _controlled, allowlisted_ proxy as an option; §4
  below is the scoped deviation (recorded as D54), opt-in via
  `EXPO_PUBLIC_SWIFT_PROXY_URL`, Android untouched.

## 3. Per-source findings

Probe titles throughout: Fight Club (`movie:550`), Inception
(`movie:27205`), Game of Thrones S1E1 (`tv:1399:s1e1`) — the repo's
standing matrix titles.

### 3.1 The buzz engine — TwoEmbed (2) and Videm (9) ✅

2embed.cc is now only a shell that iframes `vidsrc.buzz/embed/…`; Videm's
player is the same software on `videm.cc` (mirrored at `videm.buzz`, whose
`api.php` 502s intermittently). Mechanics (measured live):

1. `GET /embed/movie/<tmdb>` — 403 without _any_ Referer; any Referer works.
2. Inline `var Q = { t, ssr: { servers: [{ ref, name, lang }] } }` (signed
   refs + token in the page).
3. `GET /pl/api.php?a=race&refs=<6 refs>` (vidsrc.buzz; `/api.php` on
   videm.cc) → candidates `/_stream?id=…`; `a=play&ref=&t=` mints on demand.
4. `GET /_stream?id=` answers master/child playlists directly, **403
   `{"error":"unavailable"}` to missing/mobile User-Agents, 200 to a desktop
   Chrome UA** (measured) — the adapter declares that UA as a source header.
5. Segments live on `tok.1x2.space/content/…` with `ACAO: *`, but are
   **PNG-polyglot TS** (67-byte PNG header, then raw TS). hls.js refuses
   them; the proxy unwraps (see §4). One rendition's first segment is a
   header-only 67-byte object at the origin — see D55.

CORS: embed page, api.php and playlists all send **no ACAO** → browser
discovery and hls.js playback are blocked direct (verified in Chromium:
`discovery` phase, probe `ACAO=none`). Android/Node direct works (above).

### 3.2 VidRock (4) ✅ — contract changed under the vendored provider

The vendored CinePro provider encrypts the TMDB id (AES-CBC) and calls
`/api/movie/<enc>`; that now returns 200 with **empty URLs for every
server** (measured on 4 titles). The live frontend
(`vidrock.net/assets/index-*.js`) shows the current contract:

- `GET /api/movie/<tmdbId>` / `/api/tv/<id>/<s>/<e>`, plain id, `ACAO: *`.
- Per-server `{ url, language, flag, type }`; `url` is AES-256-GCM
  (base64url, 12-byte IV prefix, tag suffix) under the hex key the public
  bundle ships. Implemented with the existing noble-backed crypto shim.
- Media by family (measured per host): `img1.hscow.com`/`img1.fcxmb.com`
  signed HLS needs **no** headers and answers `ACAO: *` with a browser
  Origin → web-playable direct. `planetaryodyssey.xyz`/`cdn*.ngcloud.app`
  403 unless `Referer/Origin: https://vidrock.net/` → Android headers, or
  proxy on web. Some hscow 720p lines are storyboard (image) playlists —
  the validator correctly rejects them; the 480p lines play.
- Subtitles: `sub.vdrk.site/v2/…` (`ACAO: *`, verified live).

Implemented as `core/adapters/vidrock.js` (`ref-vidrock`, the same pattern
as `ref-vixsrc` beside CinePro's stale `vixsrc`). Chromium (unseeded,
Swift's player): **played 2/3 titles**; Fight Club's browser-playable lines
are storyboard-only and its real lines are Referer-locked, so it plays via
the proxy route instead (proven in the proxy run).

### 3.3 PrimeSrc (7) + the file hosts (14–21, 23) — implemented, live-gated

PrimeSrc is TMDB-keyed over file hosts:

- `GET /api/v1/s?type=movie&tmdb=550` — 200 JSON server list from any fetch
  client (measured; **no ACAO**, so web-blocked), e.g. Filemoon/Voe/Dood/
  Streamtape/Mixdrop/Streamwish/Luluvdoo links with `audio_language`.
- `GET /api/v1/l?key=…` — **Turnstile-gated**: bare requests (Node, RN
  fetch, browser fetch) receive the Cloudflare challenge page, not JSON.
  The token comes from the embed page's widget. Swift deliberately does
  not render or fake third-party bot challenges, so from Swift this step
  currently yields no links (measured 0 sources on all 3 titles, both
  platforms' fetch semantics). The adapter is implemented and will pick
  up links wherever the challenge passes legitimately.

File-host extractors (`core/adapters/lib/filehosts.js`, shared Dean
Edwards packed-JS unpacker in `lib/packed.js` — pure substitution, remote
JS is never executed):

| Host       | Mechanism (measured/reference-verified)                                              | Output  |
| ---------- | ------------------------------------------------------------------------------------ | ------- |
| DoodStream | `/pass_md5/…` → base stream + `123456789?token=&expiry=`                             | MP4     |
| Filemoon   | `GET /api/videos/<code>` → AES-256-GCM `playback{key_parts,iv,payload}` → HLS source | HLS     |
| StreamWish | optional iframe hop → packed JS → `.m3u8`                                            | HLS     |
| Streamtape | repeated robotlink `id=…ip=…` pair → `/get_video?…`                                  | MP4     |
| VOE        | `window.location` hop, obfuscated JSON + LUT alphabet in player script → `source`    | HLS/MP4 |
| MixDrop    | packed `MDCore.wurl = "…"`                                                           | MP4/HLS |
| Uqload     | `sources:["…"]` in page                                                              | MP4     |
| Supervideo | packed `file:"…"`                                                                    | HLS     |
| Fastream   | packed `file:"…"` + host Origin headers                                              | HLS     |

All nine are unit-tested with fixtures built from the live page shapes,
including a real AES-GCM round-trip for Filemoon and a VOE decode fixture
from the documented scramble. Media headers each host demands (Referer/
Origin) are returned for the §16.5 hand-off.

### 3.4 Existing-but-dead CinePro providers among the 24

- **Vidnest (6)** — `new.vidnest.fun` answers Cloudflare **523** (origin
  down) for every backend path. The vendored provider is intact but the
  service is not answering.
- **VidZee (5)** — the vendored contract (`core.vidzee.wtf/api-key`,
  `player.vidzee.wtf/api/server`) now 404s. The current player calls
  `core.vidzee.wtf/streams/<type>/<id>?s=…` and `/subs/…` (captured in
  Chromium), but answers CORS **only for its own player origin**, and the
  stream payload `{"c": …}` is decrypted by an embedded **WebAssembly**
  module. Hermes has no WebAssembly, so this cannot be ported into the
  portable core; noted, not implemented. (Its media CDN is the same
  planetaryodyssey family as VidRock's Nova servers.)
- **Vidplay (1)** — `vidplay.online` 403s Cloudflare to fetch clients; the
  known extraction chain (VidSrc→VidPlay fuToken/RC4 `mediainfo`, rotating
  keys from a GitHub `keys.json`) is bot-gated and key-rotating. No stable
  unauthenticated direct-media path was reachable to implement against.

### 3.5 Services that no longer exist (measured)

- **MoviesAPI (3)** — `moviesapi.to` and `moviesapi.club` do not resolve
  (`ENOTFOUND`) from this network.
- **Vidflix (8)** — `vidflix.club` is a parked "domain for sale" page.
- **VidLove (10)** — `player.vidlove.cc` / `vidlove.cc` DNS unresolved
  (`EAI_AGAIN`) at measurement time, though the service existed in search
  indexes. Its embed API shape is documented in §3.1's pattern family.
- **Rabbitstream (12)** — `rabbitstream.net` redirects to a domain-for-sale
  page. The family's `getSources` + AES mechanism lives on in the buzz
  engine (§3.1) and MegaCloud mirrors, neither TMDB-keyed.
- **MegaCloud (13)** — `megacloud.tv` is now an unrelated gambling site.
  The mechanism (embed id → `/getSources`, AES-256-CBC with a secret sliced
  out of the encrypted payload per the player script's switch offsets) is
  well documented upstream, but there is no live canonical host and no
  TMDB→embed-id mapping to build a provider on.
- **Embedbandit (11)** — alive and playing in its own player (captured):
  discovery is same-origin only (`/api/meta/…`, `/servers`, no ACAO), and
  the stream id is derived by an obfuscated **WASM** loader
  (`/jcdqrygdzq0h/<hash>`) — again not portable to Hermes. Its media host
  (`p1.obj5.top/api/stream/…`) answers `ACAO: *` with clean renditions
  once an id exists, which is noted for a future server-side extraction.
- **StreamHub (22)** — no canonical live embed service could be identified:
  `streamhub.to` presents a broken TLS certificate, and the name otherwise
  belongs to unrelated projects (catalogue aggregators, a Vercel API
  wrapper). Nothing to extract against.
- **Upzone (24)** — `upzone.net` is parked (Hostinger); no live service found.

### 3.6 Root causes of CORS failure (summary)

1. **No `Access-Control-Allow-Origin`** on discovery/embed/API responses
   (buzz family, PrimeSrc, VidZee (own-origin only), MoviesAPI-era APIs):
   browsers cannot even _read_ the resolution response.
2. **Forbidden headers**: buzz `_stream` and the planetary/ngcloud CDNs
   require a desktop UA / specific `Referer`+`Origin`. Browsers drop or
   refuse these from page code; RN fetch and ExoPlayer source headers can
   send them, which is why Android works where web cannot (§16.2).
3. **Bot gates**: Cloudflare 403/challenge (Vidplay, PrimeSrc `/l`,
   DoodStream mirrors), Turnstile tokens, WASM token derivation
   (Embedbandit, VidZee payload). These are access controls; Swift does
   not fake or solve them.
4. **Dead upstreams**: parked/lapsed domains and 5xx origins (§3.5) fail
   identically on every platform — several CinePro providers are in this
   class and no client-side change can revive them.

## 4. The media proxy (`worker/`, D54)

One fetch handler (`worker/handler.mjs`), deployed as a Cloudflare Worker
(`worker/index.mjs`, `wrangler.toml`). Routes:

- `GET /buzz/sources?host=&type=&tmdb=&s=&e=` — performs the buzz
  resolution server-side (embed page → race → play fallback, desktop UA +
  embed Referer) and returns proxy media URLs with language labels.
- `GET /vixsrc/sources?type=&tmdb=&s=&e=` — runs the exact
  `core/adapters/vixsrc.js` discovery server-side (added 2026-12-17, §10);
  returns the master (separate eng/ita renditions) as a proxy media URL.
- `GET /media?u=<absolute>` — playlist fetch + rewrite, or segment
  passthrough with PNG-polyglot unwrap (`unwrapTsSegment`: strips the PNG
  header, or extracts the `tsDa` chunk payload → plain TS, `video/mp2t`).
- `GET /__health`, CORS preflight (`OPTIONS` → 204).

Security (it is not an open proxy): exact-host allowlist
(`vidsrc.buzz`, `videm.cc`, `videm.buzz`, `planetaryodyssey.xyz`,
`*.ngcloud.app`, `*.1x2.space`), https + port 443 only, buzz media
restricted to `/_stream` paths, manual redirect following (≤2 hops) with
per-hop re-validation (only segment-CDN hops may land on another https
mirror — measured behaviour of `tok.1x2.space`), no forwarded caller
credentials, GET-only. Tests: `__tests__/proxy.test.ts`.

Swift side: `EXPO_PUBLIC_SWIFT_PROXY_URL` → `extra.swiftProxyUrl` →
`src/config.ts: PROXY_URL` → `media.proxyUrl` (web only,
`src/engine/runtime.ts`) → buzz/vidrock adapters. `capability.ts` offers
the buzz adapters on web **only** when a proxy URL is configured. Unset
(default), the web build behaves exactly as before plus VidRock direct.

## 5. Actual playback verification

| Run                                                    | What                                                                                                                                 | Result                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/playback-web.mjs chromium` (2026-12-16)       | All `ref-*` adapters resolved **inside Chromium** and played through Swift's player code (`playWithFallback` + hls-loader), unseeded | Controls pass (MP4 789 ms, HLS 2346 ms). **ref-vidrock played 2/3** (27205, 1399); ref-castletv 1/3 (pre-existing); buzz/primesrc = `discovery` (CORS, probes confirm `ACAO=none`). Gate regenerated: `['ref-castletv', 'ref-vidrock']` |
| `scripts/playback-proxy.mjs` (2026-12-16)              | Same harness + this repo's worker handler served from Node on loopback; Fight Club                                                   | **ref-twoembed played (3989 ms), ref-videm played (2915 ms), ref-vidrock played (2323 ms, via proxy CDN route)**                                                                                                                        |
| `scripts/cinepro-live.mjs`                             | Node extraction for vidrock/twoembed/videm/primesrc × 3 titles + manifest probes with declared headers                               | VidRock 5/8/6 streams, all probed manifests 200/206 playlists; buzz 1 master/title, 200 playlist with UA header; PrimeSrc 0 (link challenge)                                                                                            |
| Bundle check (Node import of `core/out/swift-core.js`) | `resolveSources` for movie:550                                                                                                       | ref-vidrock 5 sources (Referer/Origin on locked families), ref-twoembed/ref-videm 1 each (UA header), ref-primesrc 0, ref-castletv unchanged                                                                                            |

No iframe is involved anywhere above: every played source is a direct
media URL (HLS master or signed media playlist) loaded by Swift's
`<video>`+hls.js adapter with Swift's controls, audio-track and subtitle
systems. Audio languages are reported only where the source states them
(VidRock server `language`, buzz server `lang`, PrimeSrc
`audio_language`); quality is labelled `Auto` unless a height is in the
signed path or verified from a manifest — nothing is invented.

## 6. Android

- Extraction: identical JS adapters run in Hermes; RN fetch sends the
  declared headers (UA/Referer/Origin) that the buzz and VidRock-locked
  families require — the same hand-off proven for CastleTV/VixSrc
  (NOTES §4.7 header-chain). AES-GCM goes through the existing noble-backed
  shim (AES-GCM measured ≈11 ms on the emulator in §4.8, far under the
  400 ms rule). Metro exports build (`expo export --platform android`
  produces a 3 MB Hermes bundle including the new adapters).
- On device (2026-12-17, Pixel_6 emulator, debug build over Metro serving
  the new bundle): Home renders; tapping Inception in Continue Watching
  opens the player landscape with the ExoPlayer surface active, audio
  focus requested, and screenshot hashes differ 6 s apart (advancing
  frames) — playback runs with the expanded provider set and nothing
  crashed or regressed. The app does not log which provider served that
  playback, so this is a regression check for the whole set, not a
  buzz-specific device proof (see the polyglot risk below).
- Allowlist: `ref-vidrock`, `ref-twoembed`, `ref-videm` are Android
  `partial` (sources returned and verified in Node/bundle, and the device
  check above shows the expanded set playing; the allowlist's `ok`
  requires a first frame attributed to that specific provider, which the
  app does not log).
- Known Android risk, stated plainly: buzz _segments_ are PNG-prefixed TS.
  ExoPlayer's TS demuxer may or may not tolerate the prefix (unverified on
  device); if it does not, the session's existing fallback moves to the
  next source. The proxy route (web) unwraps them; Android has no unwrap
  stage today.

## 7. Reliability changes made en route

- **Validator segment fall-through** (D55): probe up to 3 segments when the
  probed segment is empty (measured buzz rendition quirk). HTTP/HTML/JSON
  verdicts unchanged.
- **Desktop UA as declared source header** for buzz media (D56), and
  `http.web` honours an explicit `referrerPolicy` for the buzz embed page
  (default remains `no-referrer`).
- **Harness ranking** (`scripts/harness/web-entry.ts`): first-frame
  attempts are ranked by claimed height, mirroring runtime `scoreSource`.
- Duplicate-claim handling, circuit breaker, cache and verify pipeline are
  reused unchanged; the new adapters participate like any other `ref-*`.

## 8. Tests

- New unit suites: `vidrock.test.ts` (AES-GCM round-trip + tamper,
  per-host headers, mocked flow incl. proxy wrapping),
  `buzz.test.ts` (Q parsing, race/play, proxy mode),
  `filehosts.test.ts` (packed unpacker, Streamtape/Dood/Filemoon/Voe/
  Uqload/MixDrop/Supervideo fixtures), `proxy.test.ts` (allowlist SSRF
  cases, playlist rewriting, unwrap shapes, preflight),
  `capability.test.ts` (proxy-gated web adapters), validator fall-through
  cases in `validator.test.ts`.
- Full suite: **432 tests / 36 suites pass**. `tsc --noEmit` clean.
  `expo lint` clean. `npm run core` rebuilds (28 providers, audit passes)
  and `core:verify` passes. Web + Android Metro exports build.
- Live scripts (not CI): `scripts/cinepro-live.mjs`,
  `scripts/playback-proxy.mjs`; `scripts/playback-web.mjs` gains the new
  adapters' hosts.

## 9. Remaining limitations

1. TwoEmbed/Videm/VixSrc on web require a proxy instance configured via
   `EXPO_PUBLIC_SWIFT_PROXY_URL`, hosted where the upstreams accept the
   egress (measured 2026-12-17: Cloudflare Workers IPs are soft-blocked —
   403s and placeholder segments; a residential connection works, see
   `scripts/proxy-server.mjs`). No production deployment was made from
   here. Direct CastleTV/VidRock playback needs no proxy (720p ceiling on
   the signed-HLS families; 1080p lives on the Referer-locked CDNs).
2. PrimeSrc and, through it, the nine file hosts resolve live links only
   where PrimeSrc's Turnstile gate passes a legitimate browser session;
   from Swift's fetch clients it presently yields none. Their extractors
   are implemented and fixture-verified, not live-proven end-to-end.
3. VidZee and Embedbandit hide their payloads behind WASM that Hermes
   cannot run; a future server-side extraction (worker) could revisit
   Embedbandit, whose media is already CORS-clean.
4. MegaCloud/Rabbitstream have no live canonical host or TMDB mapping;
   Vidplay remains bot-gated with rotating keys; MoviesAPI/Vidflix/VidLove/
   Upzone/StreamHub have no live service to integrate.
5. Buzz segment PNG-unwrap exists only in the proxy; direct Android buzz
   playback depends on ExoPlayer tolerating the prefix (§6).
6. Source health rotates constantly (this investigation found multiple
   contracts changed since the Nov 2026 baseline). The allowlist and gate
   must be re-measured with `matrix`/`playback:web` before each release;
   `ref-primesrc` stays blocked until its link endpoint answers fetch
   clients.

_Nothing in this work embeds a third-party player, iframe, advertisement
or external page; every counted source plays through Swift's own player
from a direct media URL Swift extracted itself._

## 10. Addendum 2026-12-17 — "no English, horrible quality" on Web (fixed)

User report: Spider-Man: Brand New Day (`movie:969681`) and The Odyssey
(`movie:1368337`) played at low quality with no English on web; Android fine.
Measured root causes (both web-only):

1. **Validator rejected every 720p hscow/castletv source by extension.**
   Those segments are TS bytes named `0.jpg`, `1.jpg`, …; `validateHls`
   returned `image playlist` from the playlist text alone, before fetching
   a segment. Web therefore fell through to 480p (reproduced in Chromium:
   720p validate-fail ×3 → 480p played). Fix: image verdicts are now by
   segment **content** (JPEG/PNG/GIF/WebP magic via `sniffKind`); TS-in-.jpg
   validates. After the fix both titles validate 6/6 castletv sources and
   play **720p direct in Chromium**.
2. **Muxed multi-audio TS plays Hindi first in hls.js.** PMT inspection of
   real segments: video PID + AAC PIDs hin/tam/tel/kan/mal/**eng (last)**.
   Media3 selects the English PID (Android fine); hls.js' transmuxer keeps
   only the first audio PID. Fix: `src/player/ts-filter.ts` — the hls.js
   fragment loader drops every audio PID but the session's preferred one
   (PAT→PMT parse per segment, keep-set cached; fMP4/single-audio untouched).
   Verified on a real Spider-Man segment (only video+eng survive) and in
   Chromium (720p playback intact; the wrapper must delegate `stats` —
   hls.js writes `loader.stats.retry`). The session passes its existing
   preference order via `setAudioLanguagePreference` — English first unless
   the viewer/settings chose otherwise.
3. **1080p/English renditions live on locked or CORS-blocked sources**
   (VidRock planetary master 2160/1080, VixSrc master with separate
   eng/ita renditions). VixSrc discovery now also runs through the proxy
   (`/vixsrc/sources`, `ref-vixsrc` proxy-gated like buzz): in Chromium the
   eng rendition is selectable (ita default → selected eng, 720p playing,
   both titles). **Egress caveat (measured):** a temporary Cloudflare
   Workers deployment bundles and answers `/__health`, but buzz/VixSrc
   discovery 403s and the planetary CDN returns 72-byte placeholder segments
   from Workers IPs; the same handler on a residential connection
   (`scripts/proxy-server.mjs`) resolves and plays all of them. So: 720p +
   English now work on web **with no proxy at all** (fix 1+2); 1080p needs
   the proxy hosted on an accepted egress, as documented in `worker/README.md`.

Tests added: `ts-filter.test.ts` (synthetic PAT/PMT segments), validator
image-content cases, proxy `/vixsrc/sources` + client mapping, capability
gate for `ref-vixsrc`. `scripts/playback-proxy.mjs` now also covers both
titles (VixSrc played 720p on all three probe titles through the local
proxy instance).

**Bring-up corrections (same day, testing the real app UI):** the first
filter build matched hls.js loader contexts `frag`/`audio`; the installed
hls.js 1.7.4 passes `media-fragment`/`audioTrack`, so the filter silently
never engaged outside unit tests (playback still worked, unfiltered —
Hindi). Fixed to the real enum values; verified end-to-end in the actual
app on desktop and Android-Chrome-on-LAN (`chosen= en 262`, 720p playing).
Separately, phone browsers on insecure LAN origins crashed at bundle load
(`Cannot set property crypto of #<Window>` from `installSubtleLite`),
which presented as "no sources found" for every title; installation is now
defensive with a module-level fallback (D59).

**1080p surfacing (same day, D63):** with the tablet proxy wired locally, no
1080p source appeared in the web app. Three measured causes, all fixed:
proxy-wrapped sources carry the proxy's `http://` LAN URL and
`computeWebPlayable` rejected every non-https URL (now loopback/RFC1918 http
is allowed; public http still is not); Auto-labelled masters never reached
verification inside the 6-check/5 s web budget behind labelled 720p sources
(now checked first); and VidRock's sequential subtitle fetch could blow the
provider timeout and discard all its sources (now parallel, 2 s-boxed — plus
fan-out concurrency 12 → 20 so slow buzz races can't starve later providers).
Verified in the real app over the LAN: the VidRock planetary master verifies
2160p, ranks first, and plays the 2160p rendition (3840-wide) through the
tablet proxy with English audio; VixSrc (720p, eng/ita renditions) plays
through the same proxy when present.

## 11. Addendum 2026-12-19 — Audio menu showed “Unknown” everywhere (fixed, D60)

User report: most movies/shows showed audio as `Unknown` with no selectable
tracks on web. Root cause: the hscow-family files are muxed multi-audio TS;
provider labels for the _same bytes_ conflict across languages, so runtime
dedupe correctly dropped every claim to Unknown — while the file's own PMT
declares the tracks truthfully. The validator now parses PAT→PMT from the
probed segment (`src/engine/ts-parse.ts`, shared with the TS filter) and
stamps `audioVerified` + the PMT language list on the source; the Audio menu
renders them as `ts:<code>` rows for the current source, and picking one
reloads it with that language as the TS filter's preference. Verified in the
real app: menu shows `Hin Tam Tel Kan Mal Eng` on Spider-Man (was `Unknown`),
default playback filters to eng@262, picking Hin reloads and filters to
hi@257 with playback continuing. No proxy is involved in any of this — it is
pure client-side, from the CORS-open direct sources.

**Silence regression found the same day (fixed):** with packet filtering
alone, Spider-Man/The Odyssey/Home Alone played _silent_ on web (decoded
audio bytes = 0 in Chromium) while Dune 2 was unaffected. Cause: the original
PMT still declared the dropped audio tracks, and hls.js' transmuxer waits on
the first declared track (Hindi) forever. The filter now also rewrites the PMT
per segment (kept entries only, MPEG CRC-32 recomputed — `src/player/ts-filter.ts`).
After the rewrite, decoded audio > 0 with the filter on for castletv+vidrock ×
Spider-Man/Home Alone/Dune 2/Odyssey, and the real-app menu/selection flows
above were re-verified end to end.

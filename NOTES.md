# Swift — engineering notes

Running log. Decisions are numbered `D<n> | decision | why`; findings record what
was **measured**, never what was assumed. Sections are appended per phase.
Decision numbers are historical per era and are **not globally unique** (the
Phase 8 list in §17 and the §20 expansion reuse numbers from §§2, 9–11); they
are kept as printed because code and reports already cite them — the section
context disambiguates.

**Status, reconciled 2026-12-22** (against the code, `README.md`, `architecture.md`
§24, `core/providers.allowlist.json` and `docs/release.md`; where an older
section below disagrees, this block and the later section win):

- Committed HEAD is `f298b86` (2026-12-14). The §20 CinePro expansion
  (2026-12-16–22) sits **uncommitted** on top of it in the working tree.
- **Phases 0–7 implemented and measured** (§4 Phase 0 spike, §§7–8 Phase 1,
  §9 Phase 2 data layer, §10 Phase 3 Home, §11 Phase 4 Detail, §12 Phase 5
  Discover, §13 Phase 6 Settings, Phase 7 engine runtime at the `D32` heading
  before §14).
- **Phase 8 (player, §17) is substantially in but formally still open.** In:
  shared session, both adapters, controls, seek bar, centred menus, captions,
  lock, picture size, speed, Previous, volume, fullscreen, keyboard; run on
  the Pixel_6 emulator and in Chromium (see §17 "Not landed yet" for what
  only a device showed). Still outstanding against the §24 acceptance list:
  a real (non-emulator) Android device, Safari on macOS/iOS, the
  `modules/swift-codecs` probe, Media Session, wake lock, Android system-bar
  hiding, in-stream text tracks, and early-batch (`onBatch`) start.
- **Phase 9 (installation and PWA, §19) implemented** in commit `a556080`:
  `src/install/`, Home `InstallButton`, manifest/icons/`index.html`,
  hand-written service worker + offline shell. Code/export-verified; the
  §27.8 real-device matrix (iPhone/iPad, Android browser, Windows
  Edge/Chrome, published GitHub release with an APK asset) is still pending.
- §18 is the 2026-12-10 reliability/performance pass. §20 (renumbered from a
  duplicate "§18") is the post-Phase-9 provider expansion.
- **Current measured engine state:** bundle = **30 providers** (17 vendored
  CinePro + 13 `ref-*`), 4 dead adapters recorded separately in the manifest;
  `npm run core:verify` passes (248 KiB bundle as reported by the verifier).
  Web gate (`src/player/web-adapters.generated.ts`): `ref-castletv`,
  `ref-vidrock` only. Android `ok`: `ref-castletv`, `ref-vixsrc`; Android
  also offers the `partial` set (`src/engine/capability.ts`):
  `ref-4khdhub`, `ref-dahmermovies`, `ref-onetouchtv`, `ref-streamflix`,
  `ref-vidlink`, `ref-lookmovie`, `ref-vidgold`, `ref-twoembed`, `ref-videm`,
  `ref-vidrock`. All 17 vendored CinePro providers still return 0 sources
  (§4.6, unchanged upstream). Web remains limited to adapters measured
  playing unseeded in a browser (D24); TwoEmbed/Videm/VixSrc are **not**
  offered on web any more (see next point).
- **There is no media proxy or backend.** The `worker/` handler, proxy
  scripts and `EXPO_PUBLIC_SWIFT_PROXY_URL` plumbing added in D54–D66 were
  removed in D67 (verified absent in the working tree; `worker/` holds only
  a leftover `node_modules/`). D54–D66 stay below as the historical record.
- Quality gates re-run for this reconciliation: **450 tests / 38 suites
  pass**, `npx tsc --noEmit` clean, `npx expo lint` clean.
- Mature filter: Android-only IMDb toggle; the web build has none (§14.3).
- **Phase 10 (updates, §21) implemented:** EAS OTA (fingerprint runtime,
  preview reception measured on the emulator), in-app GitHub APK updater,
  web SW banner; signed `v1.0.0` arm64 APK published on GitHub Releases.
  §22 follow-up (bars/captions/1080p/viewport + measured load optimisations)
  shipped by production OTA `01a2a38d…`, §23 by `01a2a71d…`; on-device
  APK-update install still pending a newer release. **Phase 11 (§24)
  done:** GitHub Pages live at `safhaat.github.io/Swift-Rewrite/`, CI +
  Playwright smoke + tag-driven APK release workflows verified;
  **Phase 12** polish is partial (§§15–16, §18) with no final
  acceptance pass recorded.
- Known lag in other `.md` files (left as-is; this file is the current
  record): `CINEPRO_INTEGRATION_REPORT.md` is a 2026-12-16/17 snapshot
  superseded by §20 D67–D70 (proxy, provider count, test counts);
  `docs/privacy.md` still says the web build falls back to TMDb's
  certification limit, which §14.3 removed.

> The `phase*:web` harnesses named in the phase sections below were consolidated
> into one script, `scripts/regression-ui.mjs`. Those names record what a past run
> used; they are not commands that exist today.

---

## 1. Machine and toolchain (measured 2026-11-27)

| Thing | Value |
|---|---|
| OS / shell | Windows, commands through Git Bash |
| Node / npm | v24.18.0 / 11.16.0 |
| Expo SDK | 58 (`expo` 58.1.0), React Native 0.88.1, React 19.3.0 |
| Android SDK | `C:\Android-SDK` (per `ANDROID_HOME`); `adb` at `C:/Android-SDK/platform-tools/adb.exe` |
| JDK | Microsoft OpenJDK 17.0.19 |
| Gradle | wrapper from prebuild, distribution cached under `~/.gradle` |
| Browsers for the web matrix | Chrome 158 (driven by Playwright in a temp dir) and Edge, plus the CDP harness |
| Test device | AVD `Pixel_6`, x86_64 (`emulator -avd Pixel_6`), debug build over Metro |
| CMake / ninja | SDK `cmake;3.22.1` (ninja 1.10.2, AGP default) and `cmake;3.31.6` (ninja 1.12.1, pinned — §4.4) |

`ANDROID_HOME` currently points at a Unity-bundled emulator directory, but
`adb` resolves from `C:/Android-SDK/platform-tools`. Prebuild + Gradle found the
SDK without extra configuration; recorded in case a later build disagrees.

---

## 2. Decisions

- **D1** | **Expo SDK 58 with a custom shell, no `expo-router`** | §3 forbids a navigation library; three tabs plus two overlays is a state machine (§7). The `create-expo-app` router template was removed: entry is `index.ts` → `registerRootComponent(App)`, `src/app/App.tsx` is the root. Verified: `npx expo export --platform web` builds from `index.ts`.
- **D2** | **`app.config.ts` (not `app.json`) with `name: Swift`, `slug: swift`, `android.package: cc.swift`, `orientation: "default"`, `web.output: "single"`, `userInterfaceStyle: "dark"`** | §3. Native folders stay generated: `android/` and `ios/` are gitignored and were produced by `npx expo prebuild -p android --clean`. Portrait is enforced at runtime in Phase 1, not by the config, so the player can rotate.
- **D3** | **jest 30 + `jest-expo` 58, `eslint-config-expo` flat config, strict TS with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`** | §3 and §22.1. `jest.modulePathIgnorePatterns` excludes `reference/`, whose vendored `package.json` files collide with the app's haste map.
- **D4** | **Plan B (portable core) confirmed; no escalation to B1/B2** | The build produces one platform-neutral ESM bundle; all 17 providers survive the audit; the runtime needs no server. The escalation rule in §16.8 is not triggered by evidence, because the *unrestricted* baseline (Node) already yields zero sources — see §4. B1/B2 change the runtime, and the runtime is not what is failing.
- **D5** | **`createProxyUrl` returns the stream URL untouched and records its headers in a `headerRegistry`** | There is no proxy server any more (§16.2). The runtime attaches the recorded headers to the source (§16.5). 38 call sites across the providers depend on this helper.
- **D6** | **`crypto` shim built on `@noble/ciphers` + `@noble/hashes`, with `webcrypto.subtle` exposed as a lazy proxy** | The audited surface is SHA-256/512, AES-CBC, AES-GCM, HMAC-SHA512 and PBKDF2 (50k/100k). `peachify` does `const { subtle } = webcrypto` **at module load**, so a plain object would capture `undefined` before the polyfill is installed; the proxy resolves per call.
- **D7** | **`Buffer`, `TextEncoder`, `TextDecoder`, `atob`, `btoa` are injected for **both** platforms, each preferring the host implementation** | §16.3 says the web bundle gets no polyfills, but browsers have no `Buffer` and four providers use it. The shims delegate to the real globals when present, so web pays only for the missing piece.
- **D8** | **CinePro pinned at commit `98ba005f75d2675877774f5a676b3bc1c4150c27` (upstream `main`), `@omss/framework` 1.1.26 (what the upstream lockfile resolves)** | §16.1 says re-check at build time; upstream `main` is still that commit. 1.1.26 differs from the reference app's 1.1.22: `getTVSources(media)` takes **one** argument (season/episode live on `media.s`/`media.e`), and `BaseProvider` exposes a `protected console` logger.
- **D9** | **Matrix harness with no browser-automation dependency: Node for the baseline, headless Chrome/Edge driven over the DevTools protocol using Node's built-in `WebSocket`** | §16.6 asks for headless Chromium. Adding Playwright/Puppeteer in Phase 0 would be a dependency the app never ships; CDP is ~80 lines. `SWIFT_CHROME` overrides the executable.
- **D10** | **`core/out/package.json` = `{"type":"module"}`** | The bundle is ESM and Node needs the marker to `import()` it for the baseline run; Metro ignores it for relative file imports.
- **D11** | **The Phase 0 screen logs the spike JSON in 3000-character chunks tagged `[spike-json]`** | logcat truncates long lines (~4 KB), so one line would be lost. Chunks reassemble losslessly; the screen also renders selectable JSON.
- **D12** | **`react-native-video` header proof deferred to Phase 8** | It needs the player dependency and a header-gated HLS source; adding a native video player in Phase 0 only to delete the spike code is churn. Recorded as an open item (§5).
- **D13** | **Windows arm64 builds pin CMake 3.31.6 through a config plugin (`plugins/withAndroidCmakeVersion.js`)** | §4.4 root-caused the arm64 failure to ninja 1.10.2 (from the AGP default CMake 3.22.1), which is not long-path aware. The plugin writes `android.cmakeVersion=3.31.6` into the generated `gradle.properties` **on Windows only**; Expo's root-project Gradle plugin applies it as `externalNativeBuild.cmake.version` on every module. It survives `prebuild --clean` because it is injected by prebuild, not hand-edited into `android/`, and it adds no dependency (no `expo-build-properties`). macOS/Linux are untouched: they have no 260-character limit and should not be forced onto a package they do not need.
- **D14** | **The audit rules live in `core/audit.mjs`, imported by `core/build.mjs` and `scripts/reference-audit.mjs`** | Task 3 asked for the reference adapters to be judged "with the same allowlist as core/build.mjs". Two copies of a rule list drift; one shared module cannot. Authored as a pure move: the rebuilt pinned bundle is **byte-identical** to the committed one, which is the proof the extraction changed nothing. `auditRequires` was added because the reference resolvers are CommonJS and the ESM import rule cannot see `require(...)` at all.
- **D15** | **The browser spike is driven by Playwright installed in the system temp directory, and the reference-adapter measurements use throwaway checkouts under `core/.vendor/`** | Neither is a dependency the app ships or a file the repository tracks. Playwright is what was asked for; `core/out/` stays the only committed build output. The CinePro `dev` checkout and the TMDB-Embed-API checkout are gitignored inputs, used once and reported, never wired into the build.
- **D16** | **The SubtleLite PBKDF2/HMAC failure is recorded as a defect to fix in Phase 7, not fixed in Phase 0** | On Hermes `PBKDF2` and `HMAC` throw `expected hash wrapped by utils.createHasher`: the shim passes the bare `sha256`/`sha512` function where `@noble/hashes` v2 expects a hasher built by `utils.createHasher`. **Fixed** in the reference-adapter task (§4.7): the hashers are passed as hasher objects and the `node-crypto` shim gained `setAutoPadding`. AES-CBC, AES-GCM and SHA-256 work and are fast, so the portable core still loads and every provider still runs; only tulnex's and vidzee's decryption paths would fail. Fixing it now would change the measured Phase 0 artefact after the numbers were taken, and no provider returns sources yet to exercise it. It is the first task of the engine runtime work (§5).
- **D17** | **The reference app's resolver adapters become first-class providers in the portable core, as `ref-*`** | §4.7: rewritten to ESM + `fetch` (axios, `https`/`http`, `fs`, `path`, `url` and cheerio are gone; `core/adapters/lib/html.js` replaces the four cheerio selectors), wrapped one `BaseProvider` per adapter (`core/providers/reference.js`), registered from `core/adapters/index.js`, and the TMDb lookups replaced by the media object the engine already has. Seven pass the audit and are in the bundle; four are recorded dead with their evidence and left out, because recovering them would mean new site-specific scraping. The `ref-` prefix keeps them apart from CinePro's own `vixsrc`/`Videasy`.
- **D18** | **Phase 7 needs a native (Kotlin) PBKDF2; AES and HMAC stay in JS** | §4.8 measured every `lite` operation on its own: SHA-256 2 ms, HMAC-SHA512 7 ms, AES-GCM 11 ms, AES-CBC 64 KiB 65 ms — 6-200× under the §16.4 400 ms threshold — while PBKDF2 costs ~89 µs per SHA-256 iteration and ~344 µs per SHA-512 one (5k: 453 ms, 50k: 4.5 s, 100k: 34.4 s). Hermes has no JIT, so this is not a debug-build artefact, and the Phase 0 conclusion that said otherwise rested on a call that threw. Phase 7 exposes native PBKDF2 behind the same `SubtleLite` interface and keeps the pure-JS path for web and Node.
- **D19** | **The web target plays HLS through hls.js; today only CastleTV and VixSrc are playable there** | §4.8: with hls.js 1.7.4 and both controls playing, `ref-castletv` resolved *and* played 6/6 sources in headless Chromium (0.8-6.1 s) and `ref-vixsrc` played 6/6 when the URL was seeded from the host (the page cannot fetch VixSrc's API itself). StreamFlix resolves but its file is a format error, OneTouchTV's manifest needs a `Referer` that hls.js cannot send, and 4KHDHub/DahmerMovies/VidLink are CORS-blocked or serve an HTML/429 body instead of media. So the web build needs an HLS player module and a per-adapter browser allowlist — not a proxy.
- **D20** | **The browser plays HLS through one `.web` loader: native on Safari, hls.js everywhere else, dynamic `import` so Android never bundles it** | §4.9: `hls-support.ts` decides (`native` for a Safari UA or a `probably` from `canPlayType`, `hlsjs` when MediaSource exists, `none` with a reason otherwise); `hls-loader.web.ts` is the only file that imports hls.js 1.7.4, dynamically. Measured: HLS through the app player 2.92 s in Chromium, 1.96 s in Firefox, and a WebKit build without MediaSource refuses with a sentence. Chromium 158 also plays a bare `<video src="…m3u8">` in 647 ms, but its `canPlayType` only says `maybe`, so hls.js stays the default outside Safari and the native-first bench belongs to Phase 8.
- **D21** | **One validator module serves both runtimes: pre-check, timeouts, ranking, and a marked fallback** | §4.9: `src/engine/validator.ts` parses master → child → segment (or a progressive range), sniffs HTML/JSON/image playlists, and ranks; `playback.ts` validates up to 12 ranked sources, four at a time, and returns the best one marked `unverified` when nothing passes. The 12 is measured: CastleTV lists 10 sources with the playable one last, and a limit of 8 reported the adapter as empty on the device.
- **D22** | **Spike screens sit behind `__DEV__` + `require`, and the release bundles are grepped to prove it** | §4.9: `src/app/App.tsx` is the production placeholder, `if (__DEV__) require('../dev/DevApp')` is the only reference to `src/dev`, and `npm run check:bundles` exports both production bundles and finds no dev marker in either (4/4 claims pass).
- **D23** | **Native PBKDF2 stays out of Phase 0, with its evidence** | §4.9: only `tulnex` and `vidzee` reach PBKDF2 in the vendored CinePro and both resolve 0 sources on all three runtimes, so no enabled, stream-verified adapter needs it. The Kotlin module lands in Phase 7 if either adapter ever yields a source; until then a native module would have no caller.
- **D24** | **A web adapter is offered only after it played a first frame *unseeded* in a browser that runs HLS** | §4.9: `scripts/playback-web.mjs` writes `src/player/web-adapters.generated.ts` from the measurement — today `ref-castletv` alone. Seeded playback is evidence about the player, not about the adapter, so VixSrc's 6/6 seeded and VidLink's 3/3 seeded (WebKit) do not put them on the list.
- **D25** | **A cross-origin `Referer` is a browser limit, recorded rather than worked around** | §4.9: `ref-onetouchtv` resolves in every browser and then fails at playback because its manifest needs a `Referer`; a page can set `Referer` only same-origin (or blank it). Fixing that needs a proxy, which §3 forbids, so the failure is classified and the adapter is excluded from the web list instead of being retried.
- **D26** | **Phase 1 animates with React Native's `Animated`, not reanimated** | Every Phase 1 transition is opacity, translate or a spring on one value, which `Animated` drives on the UI thread natively and identically on web; reanimated 4 adds worklets (and a peer package) for gestures this phase does not have, and the project has `experiments.reactCompiler` on. The library returns with the hero pan and shelf gestures in Phase 3, where worklets earn their cost. Measured after the switch: the tab capsule, sheet spring, popover, toast and reveal all animate at 60 fps in Chromium and on the emulator.
- **D27** | **Platform adapters are `thing.ts` + `thing.web.ts`, not `thing.native.ts` + `thing.web.ts`** | 3.1 asks for a shared `thing.ts` plus two overrides, but TypeScript cannot type-check an import of a module that only exists as platform variants. So the shared contract lives in `thing.types.ts`, `thing.ts` holds the native implementation and `thing.web.ts` the web one; Metro still resolves by platform. Applied to `platform/insets`, `platform/orientation` and `app/nav-sync`.
- **D28** | **Sheets render inside the page; popovers render in a `Modal`** | 6.4 gives sheet content 82 + safeBottom of clearance so the floating tab bar can sit over its bottom edge, which only works if the sheet is a child of the page (the reference does the same). A popover is anchored from `measureInWindow`, i.e. window coordinates, and an absolutely positioned child of a page adds that page's own offset on top of them — measured: the filter popover opened 232 px (the sidebar) to the right of its button until it moved into a Modal.
- **D29** | **Tabs replace a history entry, Detail and the Player push one, and in-app Back calls `history.back()` when the app pushed** | 7.6. `nav-sync.web.ts` counts the entries it pushed; `handleBack()` asks the bridge first, so the browser button and an in-app Back land on the same screen. A deep link starts at depth 0, where closing instead replaces the URL with `/`. Measured: a tab switch leaves `history.length` unchanged; Back/Forward across document navigations re-apply the route.
- **D30** | **The search field is 16 px, not the reference's 15** | 25.6: iOS Safari zooms the page into a focused input below 16 px. One pixel, and the field keeps its 46 high pill.
- **D31** | **The Phase 0 spike screens were retired** | `App` renders `Shell` unconditionally; the spike screens, `src/engine/spike.ts` and `src/engine/playback.ts` were removed once they had no remaining caller (see NOTES §13-era review). `scripts/android-matrix.mjs`, `scripts/android-playback.mjs`, `scripts/playback-web.mjs` and `scripts/header-chain.mjs` remain as historical measurement tools but now find no data; `check:bundles` still asserts the dev markers are absent from release bundles.
- **D32** | **An overlay derives `open` from the mode it was opened in and the tab's focus, instead of storing a second flag** | Storing `sheetOpen`/`popoverOpen` and closing them on resize needed a state sync, which cost an extra render on every breakpoint change and left a hidden sheet mounted inside a `display:none` layer (§8.1 #1). `open = overlay === mode && isFocused` closes on a tab switch, a breakpoint change or a pointer change without a second pass, and the `registerCloser` effect unregisters with it.
- **D33** | **Closers carry a scope (`page` | `player`)** | 7.1 fixes the order as player menu → player → page sheet → detail. A single stack could not express it: a filter sheet left open under the player would close first (§8.1 #3).
- **D34** | **History depth lives in each entry's state (`swiftIndex`), not in a counter** | The counter drifted on Forward and on entries the app did not push, after which in-app Back replaced the URL instead of popping it (§8.1 #5). `popstate` now reads the depth from the entry it landed on.
- **D35** | **The ErrorBoundary card is `surfaceElevated`** | 7.4 does not name a colour. On `surface` the secondary "Try again" pill was the same colour as the card and invisible (`docs/phase1/error-boundary-390x844.png` before the fix).
- **D36** | **`NATIVE_DRIVER` is one exported constant, false on web** | `useNativeDriver: true` on RN-web logs `Animated: useNativeDriver is not supported` for every animation start — console noise in a release build (21.4). One constant in `theme/tokens.ts`, used by all six animated components.
- **D37** | **The tab label is 400 when inactive, 600 when active** | `reference/Swift/ui/components/tab_bar.slint:47` binds the weight to `root.active`. The Phase 1 port had 600 on all three (§8.1 #10).

---

## 3. Engine build (measured)

`node core/build.mjs`:

| Step | Result |
|---|---|
| Vendor | `98ba005f…` checked out, dependencies installed with `npm ci` |
| Audit | **17 of 17 providers pass**, 0 excluded. No `fs`/`net`/`http`/`child_process`/`worker_threads`/native addon/browser automation anywhere |
| Bundle | `core/out/swift-core.js` = **197,361 bytes (192.7 KiB)**, ESM, minified, `target es2020` |
| Post-checks | no fastify, no ioredis, no child_process, no `require("fs")`, no source maps; exports `providerClasses` + `probeProviders` |

The bundle carries the whole provider layer (≈5.8 k lines of TypeScript) plus
`crypto-js`, `buffer` and the two noble packages, and still fits in 193 KiB —
comfortable for a JS bundle that ships inside the APK and the web build.

---

## 4. Findings: the feasibility spike (measured 2026-11-27)

Three known titles: `movie:550` Fight Club, `movie:27205` Inception,
`tv:1399:s1e1` Game of Thrones. Provider timeout 8 s (Node) / 6 s (web).

### 4.1 Node baseline — the "nothing is restricted" case

| Metric | Result |
|---|---|
| Providers probed | 17 (3 are `enabled = false` upstream: `02moviedownloader`, `anyembed`, `fmovies4u`) |
| Providers that returned sources | **0** |
| Timeouts at 8 s | 4 (`streammafia`, `Videasy`, `vidnest`, `vidrock`) |
| Answered with zero sources | 10, e.g. `CineSu: Stream URL is not accessible`, `Icefy: API request failed with status 500`, `VidApi: HTTP error: 404`, `VidSrc: Invalid or expired token` (the provider itself says it blocks VPN IPs), `VixSrc: Failed to fetch playlist`, `VidZee: Failed to fetch decryption key` |

**Control experiment (decisive).** The same four providers were bundled against
the **real** `@omss/framework` (no shims, `packages: 'external'`) and run in the
same Node process. Diagnostics were **identical**: `CineSu: Stream URL is not
accessible`, `VidSrc: Invalid or expired token…`, `VixSrc: Failed to fetch
playlist`, `VidZee: Failed to fetch decryption key`, all with 0 sources.
So the zero yield is **upstream/network**, not a shim or Hermes artefact.

Node's own `fetch` reaches `example.com`, `api.themoviedb.org`, `vidsrc.to` and
`vixsrc.to` with HTTP 200 in ~300 ms, so this is not a general connectivity
failure: the provider endpoints answer, but reject the requests (Cloudflare,
region/IP reputation, rotated tokens).

### 4.2 Headless Chromium (loopback origin, real CORS)

| Metric | Result |
|---|---|
| Providers that returned sources | **0** |
| Classified **CORS-blocked** | 7: `fsharetv`, `Icefy`, `vidapi`, `vidrock`, `vidsrc`, `vidzee`, `vixsrc` |
| Timed out at 6 s | 3: `streammafia`, `Videasy`, `vidnest` |
| TMDb from a page | **works** (`200`, `api.themoviedb.org` answers preflight) |
| IMDb GraphQL (`api.graphql.imdb.com`) | **blocked**: `Failed to fetch` — no CORS headers |
| Custom `User-Agent`/`Referer` from page code | **dropped**: sent `swift-spike/1.0`, server saw `Mozilla/5.0 … HeadlessChrome/158` and `Referer: http://127.0.0.1:<port>/` |

This confirms §16.2 point 1 and 2 with numbers, and adds a finding that matters
for Phase 6: **the mature-content filter cannot use IMDb's GraphQL endpoint from
the web build** — it must degrade (keep titles, "unknown is not blocked") on web.

Re-measured through the **app's own spike screen** (Playwright, real Chrome, the exported
build served from a loopback origin, 8 s timeout) at 1440x900 and at 390x844: **17 providers,
0 sources** both times, identical provider diagnostics in both viewports, 0 page errors.
The failures split the same way — provider-side rejections (`CineSu: Stream URL is not
accessible`, `VidApi: HTTP error: 404`, `VidSrc: Invalid or expired token`, `VidZee: Failed to
fetch decryption key`, `VixSrc: Failed to fetch api`), three timeouts (`Videasy`, `VidNest`,
and `Peachify` on one title) and the browser's own `Failed to fetch` where CORS or a dead
host stops the request. Chrome's network log names the causes directly:
`ERR_NAME_NOT_RESOLVED` (a provider whose domain no longer resolves), `ERR_FAILED` (CORS),
`ERR_CERT_COMMON_NAME_INVALID` and `ERR_CONNECTION_CLOSED` — 225 console errors at desktop
size, 205 at phone size, all of them provider requests.

`core/out/matrix.web.json` remains the committed web matrix (it is the one the allowlist is
built from, and it adds the control probes). The app-level run adds the two numbers this
phase needed: the 400 ms crypto check in a browser context (§4.5) and confirmation that the
web build behaves the same at phone size.

### 4.3 Engine plan decision, with the numbers

The §16.8 rule ("fewer than 8 of 17 in Hermes → escalate") is met numerically
(0 of 17), but the rule assumes the failures are runtime failures. They are not:

- the unrestricted baseline (Node, real framework) is **also 0 of 17**;
- every failure is an HTTP-level rejection or timeout from the provider site;
- B1 (OkHttp `DataSource.Factory`) and B2 (embedded Node + loopback proxy) change
  how streams are fetched and played — neither can make a rejected discovery
  request succeed.

**Decision: stay on Plan B, do not start B1 or B2.** Recorded as D4. If the
on-device run (different network, mobile data) produces sources, the plan is
confirmed with real coverage. If it also produces zero, the bottleneck is
upstream provider health, which is out of scope for this rewrite (we may not
write or rewrite provider modules, §16) and must be handled by updating the
pinned commit when upstream fixes the providers.

### 4.4 Android builds, and the Windows arm64 long-path failure (root-caused and fixed)

Until the fix below, a plain all-ABI `assembleDebug` died at `:app:buildCMakeDebug[arm64-v8a]`
while `-PreactNativeArchitectures=x86_64` succeeded.

**The exact object path that reached 260 characters** — 49 characters of staging prefix plus
211 characters relative to the ninja working directory:

```
D:\sr\android\app\.cxx\Debug\6m4s3k1u\arm64-v8a\
  rngesturehandler_codegen_autolinked_build\CMakeFiles\react_codegen_rngesturehandler_codegen.dir\
  D_\sr\node_modules\react-native-gesture-handler\shared\shadowNodes\react\renderer\components\rngesturehandler_codegen
```

It belongs to **react-native-gesture-handler**: ninja project
`rngesturehandler_codegen_autolinked_build`, target
`react_codegen_rngesturehandler_codegen`, whose object directory mirrors that library's
`shared/shadowNodes/.../components/rngesturehandler_codegen` source tree. The x86_64
staging directory is three characters shorter (`x86_64` vs `arm64-v8a`), which is exactly why
only arm64 failed. `LongPathsEnabled` was already `1`: the limit was in the tool, not the OS.

**Root cause.** The error is ninja's, not CMake's and not ours. AGP defaults to the SDK's
CMake 3.22.1 package, which bundles **ninja 1.10.2**; ninja only became long-path aware in
**1.12.0** (it declares itself `longPathAware` in its manifest and uses the Unicode file
APIs). The SDK's CMake 3.31.6 ships **ninja 1.12.1**.

**Fix — option (a), a newer CMake with its own ninja.** Expo's root-project Gradle plugin reads
the `android.cmakeVersion` Gradle property and applies `externalNativeBuild.cmake.version`
to every module, so setting one property is the whole fix (it also raises
`CMAKE_OBJECT_PATH_MAX` to 1024 by default). `plugins/withAndroidCmakeVersion.js` writes
that property into the generated `android/gradle.properties`, **on Windows only**. Option (b)
(`buildStagingDirectory`) and option (c) (`subst`) were not needed.

| Step | Result |
|---|---|
| `sdkmanager "cmake;3.31.6"` | installed beside 3.22.1; `ninja.exe --version` = **1.12.1** |
| `npx expo prebuild -p android --clean --no-install` | property present: `android.cmakeVersion=3.31.6` |
| `./gradlew :app:assembleDebug` — **all four ABIs, the default command** | **BUILD SUCCESSFUL in 8m 11s**; `app-debug.apk` = 232,950,812 B |
| `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a` (the arm64-only proof) | **BUILD SUCCESSFUL in 25s**, log line `[ExpoRootProject] Overriding CMake version: 3.31.6`, 26 `lib/arm64-v8a` entries in the 75,835,811 B APK |
| `arm64-v8a` CMake tasks in that build | configure + compile pass, 69 tasks, no path error |
| `npx expo export --platform android` | pass: 616 modules → 2 MB Hermes bytecode |
| `-PreactNativeArchitectures=x86_64` (the old escape hatch) | still works — the fix is additive |

The only thing a Windows developer must do once is install the package
(`sdkmanager "cmake;3.31.6"`, documented in README.md); the pin itself is generated by
prebuild and cannot be lost by re-running it.

### 4.5 Crypto cost (measured on the device)

The §16.4 threshold: a crypto step slower than **400 ms** means switching to the Kotlin
module. Screenshot of this exact run: `docs/phase0-android-spike.png`.

| Operation | Hermes x86_64 (`lite`) | Chrome 1440x900 (`native`) | Chrome 390x844 (`native`) | 400 ms |
|---|---|---|---|---|
| PBKDF2 50,000 SHA-256 | 90 ms — **FAILED** | 10 ms | 35 ms | under |
| PBKDF2 100,000 SHA-512 | 88 ms — **FAILED** | 60 ms | 147 ms | under |
| AES-CBC encrypt+decrypt 64 KiB | 94 ms | 2 ms | 4 ms | under |
| AES-GCM encrypt+decrypt 4 KiB | 93 ms | 2 ms | 4 ms | under |
| HMAC SHA-512 sign 1 KiB | 93 ms — **FAILED** | 2 ms | 4 ms | under |
| SHA-256 digest 1 KiB | 92 ms | 2 ms | 4 ms | under |

The six benchmarks run concurrently (`Promise.all`), so each reported number is the wall
clock of the whole batch — and that is the flaw: the batch is dominated by its slowest
member, so no row says anything about its own operation. **This paragraph is superseded by
§4.8.** In particular the three `FAILED` rows threw immediately, so their 88-94 ms measured an
argument check rather than PBKDF2 or HMAC; measured properly, PBKDF2 is 453 ms at 5k and
34.4 s at 100k on the same device, which is what D18 acts on.

The three failures are a defect in the shim, not a performance problem: `SubtleLite` passes
the bare `sha256`/`sha512` function where `@noble/hashes` v2 expects a hasher created by
`utils.createHasher` (`expected hash wrapped by utils.createHasher`). AES and SHA-256 work, so
the bundle loads and all providers run; tulnex's and vidzee's PBKDF2/HMAC decryption paths
would fail on Hermes if a provider ever returned a source. Recorded as D16 and as the first
item of the engine runtime (§5); the same three rows are the only failing measurements in
this phase.

### 4.6 Why nothing returns sources — diagnosed

**The hosts themselves** (plain `curl`, Chrome UA, this machine):

| Base URL | HTTP | IP | DNS |
|---|---|---|---|
| `https://cine.su` (CineSu) | 302 | 172.67.166.155 | resolves |
| `https://vsembed.ru/` (VidSrc) | 200 | 104.21.92.109 | resolves |
| `https://vixsrc.to` (VixSrc) | 200 | 172.67.181.211 | resolves |
| `https://streams.icefy.top` (Icefy) | **403** | 172.67.168.63 | resolves |
| `https://api.tulnex.com` (Tulnex) | **000** | — | **ENOTFOUND** — the domain no longer exists |

So this is **not** "the network is blocked". The provider hosts answer; their APIs reject the
requests (Cloudflare 403, rotated tokens, endpoints that now 404/500), and one provider's
API domain has been allowed to lapse.

**This machine is not behind a proxy and is not a datacenter.** No `*_proxy` variables, WinHTTP
"Direct access (no proxy server)", public IP `102.185.94.185`, and ip-api reports
`country=Egypt, isp=Vodafone Data, hosting=false, proxy=false` — a consumer mobile/DSL line.

**The pin is not stale.** `git ls-remote` shows `refs/heads/main` is still
`98ba005f…`, exactly the pinned commit. The only newer code is the diverged `dev` branch at
`e33c80cedf0d…` (2026-05-27 11:55 +0200, 13 minutes after the pin, 6 commits including
`fix: peachify` and `chore: sunset 02`). Audited and baselined in a throwaway checkout with
exactly the same pipeline (`core/build.mjs` copied with three constants changed, then
`probeProviders` in Node): **17 active, 0 excluded, 192.7 KiB, 0 of 17 returning sources** with
the same diagnostics. The pin was not changed.

**The reference adapters do work from here**, which is the control that proves the machine and
its network are fine. They were audited with the same allowlist (`npm run audit:reference`) and
then called exactly as `reference/engine/resolvers/eval.cjs` calls them:

| Adapter | Allowlist | Titles with sources | Streams | First stream |
|---|---|---|---|---|
| `4khdhub` | **fail** (`https`,`http`,`url`,`cheerio`,`fs`,`path`) | 3/3 | 27 | 200 |
| `castletv` | pass | 3/3 | 19 | 200 |
| `dahmermovies` | **fail** (`axios`) | 2/3 | 10 | 403 |
| `vidlink` | **fail** (`axios`) | 3/3 | 11 | 429 |
| `streamflix` | **fail** (`axios`) | 2/3 | 2 | 0 |
| `onetouchtv` | pass | 1/3 | 1 | 403 |
| `hdghartv`, `vaplayer`, `vixsrc`, `videasy`, `zxcstreams` | pass / fail (`axios`) | 0/3 | 0 | — |

**Side by side** — providers tested / returning sources:

| Source | Tested | Returning sources |
|---|---|---|
| CinePro pinned `98ba005`, Node (unrestricted) | 17 | **0** |
| CinePro pinned, headless Chromium 1440x900 and 390x844 | 17 | **0** |
| CinePro pinned, Hermes on the emulator | 17 | **0** |
| CinePro `dev` `e33c80c`, Node | 17 | **0** |
| Reference app's resolver adapters, Node | 11 | **6** (2 serve a live playlist) |

**Conclusion.** The zero is upstream provider health, not the runtime, not the shims, not the
network and not the pin: a second, independently written set of resolvers returns sources for
the same three titles from the same machine, and CinePro's newest code — on a diverged branch
that only touched peachify — is no better than the pinned commit. §16.8's escalation rule is
not met in substance, so **Plan B stays** (D4). The honest reading for the roadmap: the
provider layer is currently worth 0 sources and must be treated as unproven until upstream
catches up; it does not block Phases 1–6, which are catalog, shell and persistence.

### 4.7 Reference adapters in the portable core (measured 2026-11-28)

Phase 0 ended with CinePro worth 0 sources and the reference app's own resolvers worth 6 of
11. Before Phase 1 those resolvers were made portable, then verified and played, because a
provider layer that has never served a frame is not a proven provider layer.

**Step 1, D16 — fixed.** `pbkdf2`/`hmac` now receive the noble hashers themselves
(`sha256`/`sha512` are `createHasher` products) instead of arrow wrappers, and the
`node-crypto` shim's `createDecipheriv` gained `setAutoPadding` (CastleTV calls it). All six
crypto benches complete on the emulator (`ok: true`); the three Phase 0 failures are gone.

Their timings were initially misread — six operations all reading ~34.5 s was the bench, not
the hashers; §4.8 isolates it and records the real per-operation numbers and what they force
(D18).

**Step 2 — the rewrites.** Every adapter is now plain ESM + `fetch`; the audit in
`core/audit.mjs` passes for all seven live ones. Endpoints and request order are unchanged.

| Adapter | What was replaced | What stayed |
|---|---|---|
| `4khdhub` | `fs`, `path`, `url`, cheerio, `https` → `fetch` + two regex helpers (`core/adapters/lib/html.js`) | hubcloud → hubdrive → vcloud unpack chain |
| `dahmermovies` | `axios` → `fetch` | `a.111477.xyz` API, `p.111477.xyz/bulk?u=` unlock |
| `vixsrc` | `axios` + inline regex | `/api/movie|tv/...` → embed → playlist |
| `vidlink` | `axios` POST → `fetch` POST | `/api/batch` request body and decryption |
| `streamflix` | `axios`, Firebase REST | `data.json`, `config-streamflixapp.json`, RTDB episodes |
| `castletv` | already portable; needed the `setAutoPadding` shim | two API hosts, `tracks`/`episodes` flow |
| `onetouchtv` | `axios` → `fetch` | search → playlist |

One fix, not new scraping: the reference VixSrc adapter appended a hardcoded `&h=1` to the
master playlist URL, which now returns HTTP 403 `{"message":""}`; the identical URL without
it returns the master playlist (curl, twice, both titles). The parameter is dropped.

**Dead, with evidence, excluded from the bundle.** No new site-specific logic was written
for any of these, and no new provider was added.

| Adapter | Evidence |
|---|---|
| `hdghartv` | `api/search` answers with a redirect to `https://hdghartv.cc/closed` — the site is shut |
| `vaplayer` | API 200, but the payload carries only `title`, `imdb_id`, `file_name`, `backdrop`, `cast_urls`; `stream_urls` is gone |
| `videasy` | `api.speedracelight.com` answers HTTP 522 after ~20 s (Cloudflare origin down) |
| `zxcstreams` | DNS: `zxcstream.xyz`, `zxcprime.xyz`, `r1.zxcstream.xyz` all fail to resolve |

**Step 3 — matrix** (sources per title: Fight Club `movie:550`, Inception `movie:27205`,
Game of Thrones `tv:1399:s1e1`; 8 s budget):

| Adapter | Node | Android (Hermes) | Headless Chromium |
|---|---|---|---|
| `ref-4khdhub` | 12 / 16 / timeout | 10 / 14 / 0 | cors, cors, cors |
| `ref-castletv` | 10 / 4 / 4 | 10 / 4 / 5 | 10 / 4 / 4 |
| `ref-dahmermovies` | 5 / 5 / 3 | 5 / 5 / 3 | 0 / 0 / 0 |
| `ref-vidlink` | 3 / 3 / 5 | 3 / 3 / 5 | cors, cors, cors |
| `ref-vixsrc` | 1 / 1 / 1 | 1 / 1 / 1 | cors, cors, cors |
| `ref-streamflix` | 1 / 1 / error | 1 / 1 / 0 | 1 / 1 / 0 |
| `ref-onetouchtv` | 0 / 1 / 0 | 0 / 1 / 0 | 0 / 0 / 0 |

The bundle is now **24 providers (17 CinePro + 7 reference), 227.8 KiB**. Provider ids are
prefixed `ref-` so they cannot collide with CinePro's own `vixsrc`/`Videasy` classes.
`core/providers.allowlist.json` is regenerated from these three matrices:
**android 7/24, web 2/24** — measured, not assumed.

**Step 4 — are the streams real?** `npm run verify:streams` requests every returned source
with the headers it declares: for HLS the master playlist, one child playlist and the first
segment, for progressive files a ranged GET; a source counts only if the playlist parses and
the first segment returns media bytes (`core/out/stream-verify.json`).

| Adapter | valid / returned (Fight Club · Inception · GoT) | First real stream |
|---|---|---|
| `ref-4khdhub` | 2/13 · 3/16 · 7/15 | 2160p progressive (206, MKV) |
| `ref-castletv` | 5/10 · 0/5 · 0/4 | 720p HLS (the other titles return an *image* playlist) |
| `ref-vixsrc` | 1/1 · 1/1 · 1/1 | 720p HLS, 210,000 B first segment |
| `ref-dahmermovies` | 0/5 · 0/5 · 0/3 | HTTP 403 on every file |
| `ref-vidlink` | 0/3 · 0/3 · 0/5 | HTTP 429 on every file |
| `ref-streamflix` | 0/1 · 0/1 | fetch fails (host unreachable from here) |
| `ref-onetouchtv` | 0/1 (Inception) | master playlist HTTP 403 |

**Step 5 — playback on the device.** `react-native-video` 6.20.0, a throwaway spike screen
that resolves sources in the app, verifies a candidate with a ranged request and then plays
it, passing `source.headers` and an explicit `type`. Evidence: `docs/playback-*.png` plus
the `[playback]` log lines (`onLoad` duration, `firstFrame` currentTime, elapsed).

| Adapter | Source played | First frame | Evidence |
|---|---|---|---|
| `ref-castletv` | 720p HLS, `img1.hscow.com` | **yes**, 4.8 s (`currentTime` 0.17) | frame visible in the captured run |
| `ref-vixsrc` | 720p HLS, `vixsrc.to` | **yes**, 5.0 s (`currentTime` 0.09) | frame visible in the captured run |
| `ref-4khdhub` | 1080p MKV, `files.jiomovies.workers.dev` | **yes**, 6.9 s (`onLoad` duration 8341.06 s of media) | screen reads *playing 3/3 · ref-4khdhub* — the frame at t=0.25 s is black because the film opens on black |
| `ref-dahmermovies` | 1080p MP4, `p.111477.xyz` | no — `ERROR_CODE_IO_BAD_HTTP_STATUS` in 4.1 s | 403 on the file itself |
| `ref-vidlink` | 720p MP4 | no — `ERROR_CODE_IO_BAD_HTTP_STATUS` in 4.3 s | 429 on the file itself |
| `ref-streamflix` | Auto MP4 | no — `ERROR_CODE_IO_NETWORK_CONNECTION_FAILED` in 3.1 s | host unreachable |
| `ref-onetouchtv` | — | not attempted | 0 valid sources |

Two selection bugs the spike exposed and fixed: ranking by resolution first picked a 2160p
Google download link (which ignores `Range` and never loads), and an adapter missing from the
preferred order sorted *first* instead of last. 4KHDHub's file hosts also rotate per request
and several refuse a signed URL that Node and the emulator both get 403 from — so the player
verifies a candidate with a one-byte ranged request before mounting it, exactly as the
host-side verifier does.

**Review of the port (same day).** Reading it back found one real bug and a lot of unused
surface. `4khdhub` called `firstAnchor(...)` without importing it, so the "the page has no
`id=download` element" fallback threw a `ReferenceError` and that link was silently dropped
(the path is inside `Promise.allSettled`, so nothing surfaced); it now uses the `anchors` and
`anchorsWithClass` helpers that already existed, and the ~50-line pseudo-selector engine
(`firstAnchor`/`anchorBySelector`) that only that call site needed is gone. Also removed:
`http.js`'s `getText`/`getJson`/`postJson`/`tryJson`/`tryText` and the unused `.all` header
view, `reference.js`'s `KNOWN_QUALITIES` table (nothing read it), the `defineProperty` that
renamed each generated class, and `build.mjs`'s hand-written export table — it guessed
`get${name}Streams` and then overrode the guess with an 11-row literal, so the adapter list
existed twice; the build now takes each adapter's export name from the registry entry's own
function. `vixsrc`'s playlist parser returned `{ sources, subtitles }` where only one field
was ever read and now returns the master source or null, and `dahmermovies`' format label
used a regex that required a `/` in a bare file name, so every row said `LINK`.

Nothing measured moved: 18 of 21 reference matrix rows are byte-identical to the previous
run and the three that differ are all *higher* (4KHDHub 12->17 and a timeout->15, CastleTV
10->11 — its rotating file hosts, not the edits); verification keeps the same
valid/returned pattern (4KHDHub 3/3/3, CastleTV 5 on the movie and 0 on the others, VixSrc
1/1/1); and all three adapters that play still render a first frame on the emulator
(CastleTV 4.84 s, VixSrc 4.76 s, 4KHDHub 6.41 s).

**Phase 0 item (d), answered.** `source.headers` do reach the manifest *and* every segment,
with no proxy: CastleTV's stream needs nine headers (User-Agent, Accept, Accept-Language,
Accept-Encoding, Connection, the three `Sec-Fetch-*` and DNT) and VixSrc's needs `Referer`
plus `User-Agent`; both played their first frame on the emulator carrying exactly those
headers, and the host-side verifier fetched the same playlists and segments with them.
### 4.8 Crypto timing settled; browser playback measured (2026-11-28)

**The 34.5 s was the harness, with one genuine cost behind it.** The bench built all six
promises in one array literal inside `Promise.all`, so every operation started at the same
instant. Lite's PBKDF2 blocks the JS thread synchronously, so the other five completions sat in
the microtask queue behind it and each reported the wall clock of the whole batch. The earlier
"sequential" attempt changed nothing for the same reason: the array literal had already started
the work. Each bench is now a thunk created only when its turn comes, with a no-op control and
PBKDF2 at 5k/50k/100k to check that the cost scales with the work.

Emulator, x86_64, debug build, `subtle: lite` (`core/out/matrix.android.json`, `controls.crypto`):

| Operation | run 1 | run 2 |
|---|---|---|
| no-op (harness overhead) | 17 ms | 14 ms |
| SHA-256 digest 1 KiB | **2 ms** | **3 ms** |
| HMAC-SHA512 sign 1 KiB | **7 ms** | **6 ms** |
| AES-GCM encrypt+decrypt 4 KiB | **11 ms** | **13 ms** |
| AES-CBC encrypt+decrypt 64 KiB | **65 ms** | **66 ms** |
| PBKDF2 5,000 SHA-256 | 442 ms | 453 ms |
| PBKDF2 50,000 SHA-256 | 4,415 ms | 4,467 ms |
| PBKDF2 100,000 SHA-512 | 33,303 ms | 34,431 ms |

SHA-256 PBKDF2 costs 89-90 µs per iteration at both 5k and 50k — perfectly linear, so that is
real hashing and not overhead — and the 100k row is SHA-512, whose larger blocks cost ~3.9×
more per iteration. The symmetric operations are 2-66 ms, 6-200× under the §16.4 400 ms
threshold; PBKDF2 is over the threshold before its first thousand iterations and ~86× over it
at 100k. Two runs agree within a few percent. The same shim code in
Node (`esbuild` + `import` of `core/shims/subtle-lite.ts`) takes 0.9 ms for the digest, 57 ms
for PBKDF2 50k and 2.6 ms for 64 KiB AES-CBC, so Hermes is ~77× slower on PBKDF2 than V8.
Hermes has no JIT, so a release build will not move this number; only native code will.
CastleTV needs AES-CBC only (65 ms) and resolves 10 sources in ~1.0 s on the same device, which
is why nothing looked slow until PBKDF2 was measured on its own.

**Browser playback.** `node scripts/playback-web.mjs` (`playback:web`): hls.js 1.7.4 served
from a local copy over a loopback origin, headless Chromium, autoplay allowed, controls first so
a "nothing plays" result cannot be blamed on the harness or the machine.

| Candidate | Result |
|---|---|
| control: HLS (mux test stream) through hls.js | **PLAYED**, 979 ms |
| control: MP4 (MDN flower) | **PLAYED**, 615 ms |
| `ref-castletv`, resolved *inside the browser*, then played | **6/6 played** (0.8-6.1 s) |
| `ref-vixsrc`, URL seeded from the host, played in the browser | **6/6 played** (0.2-6.7 s) |
| `ref-streamflix` | resolves 1 source, but the file is a format error (error 4) |
| `ref-onetouchtv` | resolves 1 source, hls.js `manifestLoadError` HTTP 403 — the stream needs a `Referer` a page cannot set |
| `ref-4khdhub` | 0 — resolution is CORS-blocked, and its files are MKV |
| `ref-dahmermovies`, `ref-vidlink` | 0 — no resolution in the browser; the seeded URLs answer with an HTML page and a 429 body, which `<video>` rejects as error 4 |

Chromium's `canPlayType` answers `maybe` for `application/vnd.apple.mpegurl` but that is not a
player on this build, so every HLS row above went through hls.js. CastleTV is the one adapter
that works end to end in a browser with no help; VixSrc needs its API reached from somewhere
that is not CORS-bound. Recorded as **D19**.

### 4.9 Phase 0 hardening, measured (2026-11-29)

Seven areas, each with a before and an after. Everything below was run on this machine
unless it says otherwise; nothing is inferred from intent.

**Area 3 — Android headers across the whole chain.** `npm run headers:chain` starts a local
server on 8799 that answers six times and rejects anything without
`Referer: https://swift.example/` plus `X-Swift-Token: chain-test`: a 302 master, the real
master, a relative child, an AES-128 key, a 302 segment, then the segment.
`core/out/header-chain.json`, written by the app's own run on the emulator:

| Phase | Request | Status | `Referer` | `X-Swift-Token` |
|---|---|---|---|---|
| master | `/redirect.m3u8` | 302 | yes | yes |
| masterRedirect | `/cdn/master.m3u8` | 200 | yes | yes |
| child | `/cdn/child/index.m3u8` | 200 | yes | yes |
| key | `/cdn/child/key.bin` | 200 | yes | yes |
| segment | `/cdn/child/seg0.ts` | 302 | yes | yes |
| segmentRedirect | `/cdn/media/seg0.ts` | 200 | yes | yes |

`summary` reports `ok` for all six; the app logged `onLoad duration=10` and
`firstFrame=true currentTime=0.01`. **Before:** headers were known to reach a master playlist.
**After:** they survive a redirect *before* the master, a relative child URI, the AES-128 key
request, and a redirect *after* the segment — the four places an ExoPlayer header map
traditionally falls off.

**Area 1 — one browser HLS module, three decisions.** `src/player/hls-support.ts` decides
`native` (Safari UA, or `canPlayType` answering `probably`), `hlsjs` (MediaSource available) or
`none`; `hls-loader.web.ts` is the only file that imports hls.js (1.7.4) and it does so with a
dynamic `import()`. `check-bundles` proves no non-`.web` module imports it and that the Android
bundle has no hls.js string at all. Measured with `npm run playback:web` (hls.js 1.7.4,
autoplay granted, controls first):

| Control | Chromium 158.0.8127.37 | Firefox 159.0 | WebKit 27.2 (Playwright) |
|---|---|---|---|
| MP4 in `<video>` | 724 ms | 599 ms | 729 ms |
| native HLS in `<video>` | **647 ms** | error 4 | error 4 |
| HLS through hls.js via the app player | **2,918 ms** | **1,963 ms** | gated: `caps.hls = none` |
| MP4 through the app player (gate → validate → play) | 111 ms | 504 ms | 842 ms |
| `caps.hls` decision | `hlsjs` | `hlsjs` | `none` |

The WebKit refusal is a sentence, not a silent failure: `HLS needs hls.js, which this browser
cannot run` (`hlsAttempts[0].phase = gate`). **Contradiction corrected:** §4.7 said Chromium's
`maybe` for `application/vnd.apple.mpegurl` was "not a player on this build". A bare `<video>`
with an `.m3u8` now plays in Chromium 158 in 647 ms, so it *is* one — but `canPlayType` still
answers `maybe`, a value that cannot distinguish "a demuxer exists" from "a string matched",
and hls.js is 4.5× slower yet the only path that gives error recovery. D20 keeps hls.js as the
default outside Safari and puts the native-first bench in Phase 8.

**Recovery and fallback.** `hls-loader.web.ts` wires `ERROR` → `recoverMediaError()` once, then
`startLoad()` once, then `onFatal`; `playWithFallback` tries the next ranked source and, for a
progressive URL, an opaque (no-CORS) attempt last. Measured through the lab origin in all three
browsers: `fetchBlocked = true`, `hlsWithoutCors = null`, `hlsAttempts = [{phase: validate}]` —
the failure is classified at the pre-check, and `<video>` still plays the same MP4 with
`crossOrigin` unset (`videoMp4WithoutCors = true` in all three). A *fatal* hls.js error was not
produced by any measured stream (the blocked ones never reach hls.js; the working one never
fails), so recovery is wired and unit-adjacent but not exercised against a live fatal. Said
plainly rather than claimed.

**Area 2 — CORS, classified per adapter instead of "it fails".** Each browser reports a phase
per adapter and the host-side probe re-fetches the same URL with `redirect: 'manual'` so a 302 to
a host without `Access-Control-Allow-Origin` cannot look like a success:

| Adapter | Chromium | Firefox | WebKit | Probe |
|---|---|---|---|---|
| `ref-castletv` | **ok** (3/3 played) | **ok** (3/3) | playback (no HLS engine) | — |
| `ref-vixsrc` | discovery | discovery | discovery | 200, no ACAO |
| `ref-dahmermovies` | discovery | discovery | discovery | 200, no ACAO |
| `ref-vidlink` | discovery | discovery | discovery | 200, no ACAO |
| `ref-4khdhub` | discovery | discovery | discovery | 200, ACAO `*` (blocked anyway) |
| `ref-streamflix` | playback | discovery | discovery | 200, ACAO `*` |
| `ref-onetouchtv` | playback | playback | playback | — (its API *is* reachable) |

`ref-4khdhub` and `ref-streamflix` are the honest oddity: the host-side probe sees an
`Access-Control-Allow-Origin` that the browser does not accept, so the page's own verdict is
recorded as the measurement and the probe as context. The gate that follows from this is
`src/player/web-adapters.generated.ts`, written by the harness: **`ref-castletv` only** (D24).

**Area 4 — the browser `Referer` limit, stated as a limit.** `ref-onetouchtv` resolves inside
the browser (its API sends ACAO) and then fails at playback in all three engines: its manifest
needs a `Referer` value, and a page can set `Referer` only for same-origin requests (or blank it
with `referrerPolicy`). No rewrite fixes that without a proxy, which §3 forbids. Recorded, not
patched.

**Area 5 — one validator, two runtimes, with the numbers that motivated it.**
`src/engine/validator.ts` parses the playlist itself (master → child → first segment, or a range
request for progressive), sniffs the body (HTML, JSON, image playlist), and ranks.
`playback.ts` now calls it instead of each screen guessing, validating up to 12 sources four at
a time. The limit was measured: CastleTV listed **10** sources with the playable one **last**, and
the first version's limit of 8 made the device report the adapter as empty for three runs. When
nothing validates, the best-ranked source is returned marked `unverified` (a stale signed URL is
not a dead adapter). Unit tests: `__tests__/validator.test.ts` covers the parser, the sniffers,
the gate and the ranking; 105 tests across 9 suites pass.

**Area 6 — PBKDF2: deferred on evidence.** Only `tulnex` and `vidzee` reach PBKDF2 in the
vendored CinePro, both are enabled, and both resolve **0 sources** on Node, web and Android
(`core/out/matrix.*.json`), so no stream-verified adapter needs it. A Kotlin module now would be
code with no caller. D23 defers it to Phase 7 with this paragraph as the evidence.

**Area 7 — browser verification.** Chromium and Firefox: both control sets play, CastleTV plays
3/3 unseeded in each, hls.js handles HLS in both. WebKit (Playwright 27.2) has **no
MediaSource**, so its `caps` says `hls: none`, the gate refuses with a reason, MP4 still plays
(842 ms through the app player) and seeded VidLink MP4s play 3/3 — proof that progressive media
crosses an origin without CORS even there. Native Safari HLS therefore remains **unverified**,
because no Safari engine exists on Windows; see §5.

**Housekeeping, measured.** `npx prettier --check .` passes (`.prettierrc`: 120 cols, 4 spaces,
single quotes); `npx expo-doctor` reports **20/20 checks passed**; seven unused dependencies
removed (`expo-font`, `expo-image`, `expo-linking`, `react-native-gesture-handler`,
`react-native-reanimated`, `react-native-screens`, `react-native-worklets`) and `hls.js` added;
the arm64 debug APK fell from **75,835,811 B** to **51,990,842 B** (−31%).
`npx expo prebuild -p android --clean` then `:app:assembleDebug -PreactNativeArchitectures=arm64-v8a`
succeeds in **1 m 56 s** (218 tasks, 17 arm64 libraries, `libreactnative.so` present).
`npm run check:bundles`: 4/4 claims pass — no dev marker in either release bundle, no hls.js in
the Android bundle, hls.js imported only by web-only modules. `npm run allowlist` regenerated
`core/providers.allowlist.json` from today's measurements: **android ok 2/28, web ok 1/28**.
`npm run core` still bundles 7 live reference adapters + 4 recorded dead, 227.8 KiB.
---

## 5. Pending work and deliberate omissions

> Phase 0-era list, as written 2026-11-29. Later sections supersede parts of
> it: items 1–2 are closed, item 3's bundle is now 30 providers (§20), item 4's
> web gate is now `ref-castletv` + `ref-vidrock` (§20/D67), and items 5–9 are
> still open under Phases 8/11/12. For current status see the header block.

1. ~~**`SubtleLite` PBKDF2 and HMAC** throw on Hermes (D16).~~ Done — fixed (§4.7) and then
   measured per operation (§4.8). PBKDF2 is far too slow in pure JS, and no enabled,
   stream-verified adapter needs it, so it is **deferred to Phase 7 with evidence** (D23, §4.9).
2. ~~**`react-native-video` header hand-off** (§24 item d): deferred to Phase 8 (D12).~~ Done
   — three adapters played a first frame on the emulator with `source.headers` applied to the
   manifest and every segment, §4.7, and §4.9 extends that to a redirect before the master, a
   relative child, the AES-128 key and a redirect after the segment. D12 is closed.
3. **Provider yield**: CinePro is 0 of 17 on every runtime (§4.6), unchanged and upstream. The
   reference adapters carry the layer: 7 live in the bundle, 3 have valid streams (§4.9), 2
   played a first frame on the device.
4. **Web offers one adapter** (`ref-castletv`, D24). VixSrc, DahmerMovies, VidLink and 4KHDHub
   are blocked at their own API origins (no usable `Access-Control-Allow-Origin`, measured with
   `redirect: 'manual'`), which a client-side app cannot change; StreamFlix resolves and then
   serves a bad body; OneTouchTV needs a `Referer` a page cannot set (D25). Seeded playback
   proves the player, not the adapter, so those do not join the list.
5. **Safari's native HLS path is unverified.** The Playwright WebKit build on Windows has no
   MediaSource, so it exercises the `none` branch; the `native` branch needs a macOS Safari
   `canPlayType` / playback run. Hand this back rather than calling it tested.
6. **hls.js fatal-error recovery is wired, not exercised.** No measured stream produces a fatal
   error (the blocked ones never reach hls.js and the working one does not fail), so
   `recoverMediaError` → `startLoad` → `onFatal` has no run behind it yet.
7. **Chromium 158 plays native HLS** (647 ms) while hls.js takes 2,918 ms on the same stream, but
   `canPlayType` answers `maybe`, which cannot be trusted. Bench a native-first path in Phase 8.
8. **Deployed origin** (§24 item c): browser numbers come from a loopback `http://` origin,
   which reproduces CORS and forbidden-header rules but not the `https` mixed-content rule.
   Re-measure on the real origin in Phase 11.
9. **A physical phone** is still untested: the emulator is x86_64, so the arm64 libraries are
   built (51,990,842 B APK, §4.9) but never executed. `assembleDebug` producing them is
   necessary, not sufficient.
10. **Metro served a stale bundle.** After editing `src/`, a running Metro kept handing the
    device the previous build for three playback runs — new log lines never appeared — until it
    was restarted with `--clear`. Measurement runs must restart Metro first; the device numbers
    in §4.9 were taken after that restart.

---

## 6. Phase 0 acceptance

| Item | State |
|---|---|
| Scaffold (Expo 58, strict TS, lint, jest, folder layout, NOTES, README, `reference/`) | pass |
| `npm run core` builds vendor → audit → shim → bundle | pass (17/17, 192.7 KiB, byte-identical after D14) |
| `core/out/matrix.*.json` committed | pass (node, web and android) |
| `providers.allowlist.json` filled from measurements | pass — **regenerated 2026-11-29** from `stream-verify`, `matrix.*`, `browser-playback` and the device run: **android ok 2/28, web ok 1/28**, every other row carrying its state and reason (§4.9) |
| Engine plan recorded with numbers | pass (D4, §4.3, §4.6) |
| Dev build compiles for **all four ABIs** on Windows | pass (§4.4, 232,950,812 B APK, 8m 11s); re-verified for arm64 after the dependency prune: `prebuild --clean` + `assembleDebug` **1m 56s**, **51,990,842 B**, 17 arm64 libraries (§4.9) |
| Dev build boots on a device and runs the spike | pass (emulator, `docs/phase0-android-spike.png`) |
| Web build boots in a browser, desktop and phone viewport | pass (1440x900 and 390x844, 0 page errors) |
| Browser playback | measured (§4.8, §4.9): Chromium **3/3** and Firefox **3/3** for CastleTV unseeded; WebKit has no MediaSource and refuses HLS with a reason; VixSrc plays seeded in Firefox but its API is not CORS-enabled, so the web list is CastleTV only (D24) |
| Browser HLS module: native on Safari, hls.js elsewhere, never in the Android bundle | pass — HLS through the app player 2,918 ms (Chromium) / 1,963 ms (Firefox); WebKit gated with `HLS needs hls.js, which this browser cannot run`; `check:bundles` proves hls.js is absent from the Android bundle and imported only by web-only modules (§4.9) |
| Android headers across master, child, key, redirects and segments | pass — 6/6 phases carried `Referer` + `X-Swift-Token`, including a 302 before the master and a 302 after the segment; AES-128 key fetched, first frame rendered (`core/out/header-chain.json`, §4.9) |
| CORS classified per adapter, with the gate that follows | pass — every one of the 7 live adapters has a measured phase and, where relevant, a probe with its `ACAO`; the browser gate is generated from that measurement (§4.9) |
| One shared, unit-tested validator with pre-check, timeouts, ranking and fallback | pass — `src/engine/validator.ts` used by `playback.ts`; 105 tests in 9 suites; the 8→12 limit fix traced to CastleTV's 10 sources (§4.9, D21) |
| PBKDF2 decision recorded with evidence instead of a module with no caller | pass — only tulnex and vidzee reach it, both resolve 0 sources; deferred to Phase 7 (D23) |
| Dev-only boundary verified in the release bundles | pass — 4/4 `check:bundles` claims: no dev marker in the web or Android export, no hls.js in Android, hls.js imported only by web-only modules (D22) |
| Housekeeping: format, doctor, prune, secrets, large files | pass — `prettier --check` clean, `expo-doctor` 20/20, 7 unused deps removed (APK −31%), no secret and no file above 1 MiB except `package-lock.json`, the icon assets and one screenshot (§4.9) |
| Crypto measured per operation against the §16.4 400 ms threshold | measured (§4.8): SHA-256 3 ms, HMAC 6 ms, AES-GCM 13 ms, AES-CBC 66 ms — all pass; PBKDF2 453 ms at 5k and 34.4 s at 100k — fails, so Phase 7 needs native PBKDF2 (D18) |
| No CinePro provider returning sources | measured, 0/17 on three runtimes — upstream, §4.6. The reference adapters now serve this layer: 7 in the bundle; device playback 2026-11-29 rendered a first frame for 2 of the 6 candidates (CastleTV 4,886 ms, VixSrc 4,255 ms), the other four answering 403/429/connection-failed (`core/out/playback-android.json`) |

---

## 7. Phase 1: shell, design system and platform adapters (measured 2026-11-29)

**What exists now.** `theme/` (tokens, `layout.ts` with `useLayout`, `useInputMode`, `useMotion`), `ui/` (icons, Backdrop, TabBar, SideNav, Sheet, Popover, Pill, RoundButton, Toast, Reveal, Spinner, Page frame), `app/` (nav store, `route.ts`, `nav-sync`, Shell, ErrorBoundary, boot), `platform/` (insets and orientation, native and web), `pages/` (Home, Discover, Settings) and `public/` (index.html, manifest, icons). The three tab pages are deliberately empty apart from the reference header; Detail and the Player are stubs that exist so the Back order and the deep links can be measured.

### 7.1 Breakpoints, measured at the four windows

`node scripts/phase1-web.mjs` (Chromium 158, 31 checks):
| Window | Navigation | Measured | Gutter | Other |
|---|---|---|---|---|
| 390x844 | floating tab bar | present, no side nav | 16 | screenshots `home/discover/settings-390x844.png` |
| 820x1180 | rail | 80 px | 24 | `…-820x1180.png` |
| 1280x800 | sidebar | 232 px | 32 | `…-1280x800.png` |
| 1920x1080 | sidebar | 232 px, content capped at 1600 and centred | 40 | `…-1920x1080.png` |

Compact geometry is the reference app's own: title row 48 high at `safeTop + 12`, title 34/700, controls 46, discover filter and field in one 46 row with an 8 gap, page bottom padding `32 + 112` for the pill. The token values are copied from `reference/Swift/ui/theme.slint` and the tab bar from `ui/components/tab_bar.slint` (62 high, radius 31, `#141419F2`, 1 px `#FFFFFF24`, capsule `#FFFFFF14` inset 6/4, icon 23 at y 11, label 10 at y 38).

### 7.2 Breakpoints switch live

Same page, no reload, measured: 1024 sidebar → 600 rail (80 px) → 599 floating bar → 1439 sidebar (232) → 1440 sidebar (232). `useLayout()` reads `useWindowDimensions`, so a resize re-renders one component tree; nothing remounts, and the active tab's layer keeps its state.

### 7.3 Browser history, deep links, titles

- A tab switch uses `replaceState`: `history.length` stayed 7 → 7 across Home → Discover → Settings.
- Back and Forward across document navigations re-apply the route: `/discover` → Back → `/` with Home visible → Forward → `/discover` with Discover visible.
- Deep links: `/discover`, `/movie/550` (opens Detail, tab bar not rendered), `/watch/tv/1399/1/1` (opens the Player), `/nope` → Home with the URL normalised to `/`.
- `document.title` follows the route (`Swift · Discover`, `Swift · Detail`, …).

### 7.4 Back order

- Web: Escape closes the topmost thing — measured on the filter popover (expanded, pointer-fine) and the filter sheet (compact), each leaving the page underneath. `Esc` on the Player stub returns to `/`.
- Android (emulator, `Pixel_6`, 1080x2400): tapping the floating bar opens Discover; the filter button opens the sheet; **Back closes the sheet and the app stays**; a second Back exits to the launcher (`topResumedActivity=…nexuslauncher`). Screenshots: `docs/phase1/android-{home,discover,sheet,after-back}.png`.

### 7.5 Two bugs the measurements found (both fixed)

1. **Absolute children ignore their parent's padding.** The tab layers started at x=0 under a `paddingLeft: navWidth` container, so on a sidebar window the sidebar swallowed every click on the page beneath it (Playwright refused to click the filter button: "subtree intercepts pointer events"). Fixed with `marginLeft`, which moves the box the absolute children are measured against.
2. **The popover opened 232 px to the right of its button.** It was positioned with `measureInWindow` coordinates inside a page that is itself offset by the sidebar. It now renders through a `Modal`, so its coordinates are window coordinates.

### 7.6 Phase 1 acceptance

| Item | State |
|---|---|
| Compact web equals the reference app's phone UI | pass for the shell: tokens, title row, controls, floating pill and page paddings are the reference values (`theme.slint`, `tab_bar.slint`, `home.slint`, `discover.slint`, `settings.slint`), verified in `docs/phase1/*-390x844.png`. The pages themselves are empty by design until Phases 3-6 |
| Layouts switch live at 600, 1024 and 1440 | pass — measured at 599/600/1024/1439/1440 with no reload (§7.2) |
| Browser Back/Forward and deep links work | pass — 31/31 `phase1:web` checks (§7.3) |
| Android Back order stub | pass — sheet first, then exit (§7.4); the player/detail entries exist in the store and are exercised on the web with the same handler |
| Tokens, `layout.ts`/`useLayout`/`useInputMode`, icons, Backdrop, TabBar, SideNav, Sheet, Popover, Pill, RoundButton, Toast, Reveal | pass — all present and used; Backdrop's dissolve path has nothing to paint yet (no artwork until Phase 3), the rest are exercised by the pages or the acceptance run |
| Nav store, back handling, History API sync | pass — `__tests__/nav.test.ts` (5 cases) and `__tests__/route.test.ts` (11 cases) |
| Insets and orientation adapters | pass for the shared contract and the web `env()` probe; the Android settled-inset path (6.2) is exercised by the emulator's status bar being read correctly, but "after rotating back from the player" cannot be measured until Phase 8 has a player |
| ErrorBoundary | pass — wraps the app, each page and (Phase 8) the player; the fallback card and Try again are wired, and a render error was not provoked in this run |
| `public/` PWA skeleton | pass — `public/index.html` (viewport-fit, theme colour, manifest link, dark background, RN reset), `manifest.webmanifest`, five generated icons (`scripts/make-pwa-icons.ps1`), copied into `dist/` by the export |
| Quality gates | pass — prettier clean, `expo lint` clean, `tsc --noEmit` clean, **129 tests in 12 suites**, `expo-doctor` 20/20 |

### 7.7 Known limits and deliberate omissions

1. **The backdrop is wired but empty.** With no TMDb data there is no artwork, so the 700 ms dissolve and the blur cost are unmeasured; Phase 3 is where they get a real image.
2. **No service worker yet** (Phase 9), so the PWA skeleton installs but does not work offline; `offline.html` and `sw.js` are not present.
3. **The Detail and Player are stubs.** They exist for the Back order and the URLs; the real pages are Phases 4 and 8.
4. **Chromium only on web.** Safari/iOS insets, `black-translucent` status bars and the collapsing toolbar (`visualViewport`) cannot be exercised on Windows; the code paths exist and are reported as unverified, not as working.
5. **The emulator is x86_64.** The floating bar, the sheet and the Back order were measured there; arm64 is built but not run.
6. **Focus trapping in sheets/popovers** (25.5) is not implemented yet: the cards are reachable and labelled, but Tab is not trapped. It lands with the accessibility pass in Phase 12.

---

## 8. Phase 1 review and hardening (measured 2026-11-30)

The brief was correctness, not new features: click every control, force the
error boundary, resize with overlays open, rotate the emulator, audit the
keyboard, then remove what is dead and prove the rest. Nothing here is Phase 2.

### 8.1 Findings

| # | Where | What was wrong | Fix | Evidence |
|---|---|---|---|---|
| 1 | `pages/DiscoverPage.tsx` | A hidden tab kept its filter sheet mounted **and** its closer registered, so Escape and Android Back were swallowed while nothing was visible | `open` is derived (`overlay === mode && isFocused`), and the closer is an effect on that value | Before: `sheetInDom=true` after a tab switch; after: `phase1:web` "switching tabs closes the sheet" and "Escape on Settings has nothing left to close" |
| 2 | `app/nav.ts` | The Detail close timer was never cancelled, so a title opened within 260 ms was unmounted by the previous close | The store owns one timer, cancels it in `openDetail`/`applyRoute`, and only clears the target it started on | Tests "does not unmount a Detail opened while the previous one was animating out", "ignores a second close" |
| 3 | `app/nav.ts` | A page sheet closed before the player that covered it; 7.1 says player menu → player → sheet → detail | Closers carry a scope; `handleBack` walks that order | Tests "closes the player before a page sheet…" (both orders) |
| 4 | `app/Shell.tsx` | The navigation was rendered after the page, so Tab reached content first (25.5) | Navigation first in the tree, layered with z-index 0/1/2/3/4/5 (7.2) | `phase1:web` "Tab reaches the navigation first — tab-home → tab-discover → tab-settings → home-search" |
| 5 | `app/nav-sync.web.ts` | History depth was a counter; it drifted on Forward and on entries the app did not push, after which in-app Back replaced the URL instead of popping it | Depth is stored per entry (`swiftIndex`) and read back on `popstate`; Detail/Player Back go through `handleBack` | `phase1:web` "Detail Back pops its history entry instead of stacking another" |
| 6 | `ui/Popover.tsx` | The left clamp used `window.innerWidth` with a native fallback that evaluated to `anchor.x - 8` | Uses the `useWindowDimensions().width` it already had | Typecheck + the popover still opens under its button at 1280 |
| 7 | `app/ErrorBoundary.tsx` | Detail and Player were not inside any boundary (7.4 asks for both) | Both stubs are wrapped in `Shell` | Player crash: card shown, Escape returns to `/` |
| 8 | `app/ErrorBoundary.tsx` | The card was `surface` and so was the "Try again" pill — the button was invisible | Card is `surfaceElevated` (D35) | `docs/phase1/error-boundary-390x844.png` |
| 9 | `ui/TabBar.tsx` | `new Animated.Value(0)` allocated on every render for every inactive slot | Indexed read of the array that is built once | Typecheck; no behavioural change |
| 10 | `ui/TabBar.tsx` | Label weight was 600 on all three tabs | 400 inactive / 600 active, as `tab_bar.slint:47` binds it (D37) | Web and Android screenshots: Home semibold, Discover/Settings regular |
| 11 | `app/boot.ts` | `setGlobalHandler` replaced React Native's handler, swallowing the development overlay | Chains to `getGlobalHandler()` | Code + typecheck |
| 12 | `theme/useInputMode.ts` | One `matchMedia` query, listener and state per consumer (layout + every hoverable control) | One module-level query behind `useSyncExternalStore` | Typecheck; hover still gates on mouse |
| 13 | `theme/layout.ts` | `useLayout()` returned a new object every render, so every page re-rendered on every tab switch | `useMemo` over primitives + `memo` on the three pages | Render counts in 8.2 |
| 14 | `ui/Page.tsx`, `pages/SettingsPage.tsx` | Content-width maths written out three times | `Layout.contentWidth` from `theme/layout.ts` | Same pixels at all four sizes |
| 15 | `public/index.html` | No focus ring: the browser's 1 px white `auto` outline | 2 px `#0A84FF`, 2 px offset, `:focus-visible` only (25.5) | Computed style `solid 2px rgb(10, 132, 255)`, offset 2 px |
| 16 | `app/Shell.tsx` | `/` switched to Discover without focusing the field (25.5) | `requestSearchFocus()` in the store; Discover focuses on the bump | `phase1:web`: the focused element is `discover-search` |
| 17 | `ui/Sheet.tsx` | The X is 30 px, below the 44 px touch minimum (25.5) | `hitSlop={7}` keeps the 30 px look and gives 44 px of area | `phase1:web`: the X still measures 30 |
| 18 | `ui/Toast.tsx` | Toast was centred on the window, not the content area (25.3) | `insetLeft` from the shell | `docs/phase1/toast-390x844.png` |
| 19 | `ui/Spinner.tsx` | Opacity animated with `useNativeDriver: false` | Native driver where available | Code |
| 20 | six animated components | `useNativeDriver: true` on web logs a warning per animation start | One `NATIVE_DRIVER` constant, false on web (D36) | Web console: 0 errors, no driver warning |
| 21-22 | `ui/RoundButton.tsx`, `theme/tokens.ts`, `ui/Popover.tsx`, `ui/Sheet.tsx`, `ui/TabBar.tsx`, `app/route.ts`, `app/nav.ts`, `ui/icons.tsx`, `theme/useInputMode.ts`, `platform/insets*.ts` | Dead code: the unused `active` prop, `gradientStops`, `POPOVER_SURFACE`, `sheetEasing`, `TAB_BAR_CLEARANCE`, `TAB_LABEL_SIZE`, `isTab`, `closerCount`, exported `GLYPHS`/`FINE_POINTER_QUERY`/`queryFrom`, two `ZERO_INSETS` re-exports | Removed or made module-private | `npx knip`: no unused export left in the Phase 1 modules |
| 23 | `app/boot.ts`, `app/ErrorBoundary.tsx` | `console.error` in release builds (21.4) | `__DEV__` only; the boundary card still shows the message | Code |

Not a defect, but missing from Phase 1: 25.5's mouse hover. `ui/useHover.ts` is
one mouse-only hook, used by the round buttons, the secondary pill and the
navigation rows. A touch window gets no hover at all — asserted in `phase1:web`
("no sticky hover on a touch window", background stays `rgba(0, 0, 0, 0)`).

### 8.2 Numbers

| Measure | Before | After |
|---|---|---|
| Page renders, three-tab switch (3 pages) | 9 | 6 |
| `DiscoverPage` renders, 390 → 1280 → 390 | 4 | 2 |
| `TabBar` renders, one resize | 2 | 1 |
| Sheet open / close renders | 3 / 2 | 3 / 2 (unchanged) |
| Phase 1 source (app, theme, ui, pages, platform) | 2,533 lines | 2,749 lines (+460/−230 across 29 files; about 95 of the added lines are comments recording these measurements) |
| Tests | 129 in 12 suites | 140 in 13 suites |
| `phase1:web` checks | 31 | 48, all pass |
| Web export | 28 files, 7.1 MiB | 28 files, 7.1 MiB |
| Android export | 27 files, 8.1 MiB | 27 files, 8.1 MiB |

`npm run phase1:soak` (200 tab switches, 40 resizes, 40 sheet open/close cycles
in 9 s): live listeners on `window`/`document` identical before and after
(`resize` 3, `orientationchange` 2, `popstate` 1, `keydown` 2, …), JS heap after
a forced GC 8.1 → 8.9 MB, `history.length` 2 → 2, no page errors.

### 8.3 What knip reports, and why each survivor stays

`npx knip` lists `src/dev/*`, `src/engine/*`, `src/player/*`, the reference
`build.mjs` files and `scripts/android-playback.mjs` as unused files. They are
the Phase 0 spike, still exercised by `check:bundles` (as absent) and owned by
Phase 8, which replaces them with the real player. `src/ui/Reveal.tsx` and
`src/ui/Spinner.tsx` are specified components (6.3, 6.4) with no caller until
Phase 3's cards and shelves; `useToast`/`Toast` likewise wait for the first real
transient message. `theme/tokens.ts` exports the full 6.1 token set, `config.ts`
the two placeholders chapter 4 requires, and `expo-navigation-bar` is the
system-bar module 7.3 needs when the player lands. Those are recorded as
spec-owned rather than deleted.

### 8.4 Verified on each runtime

| Runtime | What was actually done |
|---|---|
| Chromium 158, 390x844 / 820x1180 / 1280x800 / 1920x1080 | 48 checks: layouts, live breakpoints, history, deep links, keyboard order and ring, Enter/Space, `/`, scrim tap, Escape, tab-switch and resize overlay state, touch emulation, clean console |
| Firefox 159, 390x844 and 1280x800 | floating bar → rail at 1280, filter popover opens and Escape closes it, 0 console errors |
| Android emulator (Pixel_6, x86_64) | shell with the floating bar, filter sheet, **Back closes the sheet and the app stays**, second Back exits; debug build from Metro over `adb reverse` |
| Android rotation (temporary unlock, reverted) | portrait `insets {top 48.76, right 0, bottom 24, left 0}`, window 411x914, compact → landscape `{top 24, right 0, bottom 24, left 48.76}`, window 914x411, **medium** (rail appears) → back to portrait with the original insets, no stale 0 (6.2) |
| Error boundary | page crash card with a working tab bar and a usable other tab, then **Try again recovers**; player crash card, Escape back to `/`; `error-boundary-*.png` |
| Toast | shown, removed after 3 s (`docs/phase1/toast-390x844.png`) |

### 8.5 What is still unverified, and who owns it

1. **Focus trapping** in sheets and popovers (25.5) — Phase 12. Escape, Tab
   order, names and roles are measured; Tab is not trapped inside a card.
2. **`prefers-reduced-motion`** — 6.1 routes every duration through
   `useMotion()`, and the 0 ms path is unit-tested, but the Settings switch that
   drives it arrives with Phase 6's settings store.
3. **Scroll state across a resize** — no page has scrollable content until
   Phase 3, so only the search query and the overlay state could be measured.
4. **iOS/Safari** — insets, `black-translucent` status bars and the collapsing
   toolbar cannot be exercised on Windows.
5. **Real touch hardware** — touch is emulated (`hasTouch`); the hover and
   overlay checks exercise the same code paths, but no physical device was used.
6. **arm64** — the emulator is x86_64; the arm64 APK is built but not run.

## 9. Phase 2 — the data layer (measured 2026-11-30)

Chapters 8 to 12 and 9.3 only: models and card view-models, the KV adapters, the
five stores, the TMDb client, the ranker and the mature filter. No page reads
them yet — Phase 3 draws the first shelf — so everything here was exercised
through `src/dev/DataScreen.tsx`, a probe that is not imported by the app.

### 9.1 Decisions

| # | Decision | Why |
|---|---|---|
| D38 | `react-native-mmkv` 4.3.2 plus its required peer `react-native-nitro-modules` 0.37.2 | 9.3 names MMKV; `expo install` resolves v4 for this SDK, and v4 is Nitro-based, so the peer is part of adding the sanctioned library rather than a second choice |
| D39 | The web waits for `kv.ready` in `App.tsx`, not in `boot()` | `boot()` is synchronous and called from an effect; the gate is one `useState` that starts `true` on Android, so nothing changes there. Without it the first frame shows default settings and empty shelves |
| D40 | `kv.ts` falls back to `createMemoryKv()` when MMKV cannot be created | The app keeps running with defaults instead of throwing at import; `persistent` reports which backend is live |
| D41 | The parental cache is a class taking a `KV`; the mature filter and the TMDb client are factories taking deps | Tests inject a memory KV, a fake clock and a fake `fetch`; no test-only exports or module resets in production code. `parentalCache`, `mature` and `tmdb` are the singletons the app uses |
| D42 | The severity vocabulary and `blocks()` live in `data/mature.ts`; `UNRATED_TTL_S` lives in `storage/parentalCache.ts` | Keeps the cache free of an import cycle with the filter that owns it |
| D43 | `cacheEntries` (600 Android, 200 web) is exported by each KV adapter | 9.3 and 10.4 make it a platform difference; 3.1 says such differences live in the adapter |
| D44 | Settings use the same `Debouncer`/`runOnBackground` as the envelopes, with a `touched` flag | One debounce implementation, one AppState listener, and the web hydration cannot overwrite a change made before IndexedDB finished opening |
| D45 | The web KV calls `unref()` on its `BroadcastChannel` when the host has it | Node keeps the event loop alive for a channel; browsers have no `unref`, hence the optional call |
| D46 | The offline fallback serves a stale body only after a **network** failure | A 401/403 keeps failing loudly instead of hiding a bad key behind a cache |
| D47 | `language` is appended when the URL is built, not in `params` | Cache keys stay independent of transport details while every request still sends `en-US` (10.2) |
| D48 | An item with no name is dropped alongside one with no poster | Both would render as an empty card; TMDb returns an empty string now and then |
| D49 | `formatDate` rejects impossible days (`2026-13-01`), not just malformed strings | A wrong date is worse than the em dash the UI shows for `''` |
| D50 | A missing IMDb id is cached for 30 days like a found one | 9.2 fixes the `imdbid:<kind>:<id>` shape for a month; a title TMDb does not link stays unrated instead of being re-asked on every shelf |
| D51 | The probe is mounted by swapping `index.ts` for a measurement run, then restored | It must not be importable or Metro would ship it; `check:bundles` now also greps `swift-data-probe` and reports 4/4 PASS |

### 9.2 Numbers

| Measure | Phase 1 | Phase 2 |
|---|---|---|
| Tests | 140 in 13 suites | 203 in 20 suites (+63) |
| Data-layer source (`src/data`, `src/storage`) | — | 2,291 lines in 21 files |
| Probe screen | — | 275 lines, dev only |
| New test source | — | 1,142 lines |
| Web export | 28 files, 7.1 MiB | 28 files, 7.10 MiB (JS 740 KB) |
| Android export | 27 files, 8.1 MiB | 27 files, 8.15 MiB (hbc 1,826 KB) |
| `expo-doctor` | 20/20 | 20/20 |
| `check:bundles` | 4/4 | 4/4 |

The export totals did not move at the recorded precision: no page imports the
data layer yet, so it is tree-shaken out of both release bundles (the probe is
the only caller and it is not in the graph). That is the same property
`check:bundles` measures for the Phase 0 screens.

### 9.3 Verified on each runtime

| Runtime | What was actually done |
|---|---|
| Chromium (Playwright, channel `chrome`, 390x844) | Probe: 81 TMDb requests, 4 IMDb requests, 0 failed, 0 console errors, 10.8 s for the whole page. Ranked Home lists for films and shows with the filter off and on; detail with certification; season; external id; timings below |
| Chromium, persistence | "Write sample" then reload: `saved=1 watched=1 progress=1` and `autoplay=false` from `settings`; the row read back out of IndexedDB |
| Chromium, corrupt storage | `progress` overwritten with broken JSON, reload: `progress=0` while `saved=1 watched=1` and the settings survive; the page keeps running (`docs/phase2/web-corrupt.png`) |
| Chromium, offline | Every non-localhost request aborted, page reloaded: lists 0–16 ms, mature `48 of 60` in 10 ms and `35 of 60` in 2 ms, detail/season/external id 0–1 ms, **0 external attempts** (`docs/phase2/web-offline.png`) |
| Android (Pixel_6, x86_64) | Probe: lists 72–847 ms cold, 0–1 ms warm; detail 74 ms; season 101 ms; external id 0 ms; mature `48 of 60` in 1,925 ms and `35 of 60` in 1,561 ms, `degraded=false` (`docs/phase2/android-probe*.png`) |
| Android, restart | Force-stop then relaunch: `autoplay=false`, `saved=1 watched=1 progress=1`, every list 0–7 ms, mature 5 ms and 2 ms (`docs/phase2/android-after-restart.png`) |
| Android, corrupt storage | `progress` corrupted on disk, restart: `progress=0`, `saved=1 watched=1`, settings intact, app running (`docs/phase2/android-corrupt-reset.png`) |
| Android, offline | `iptables -I OUTPUT ! -o lo -j REJECT` with `10.0.2.2` (Metro) allowed, app restarted: every list served from MMKV in 0–9 ms, mature `48 of 60` in 10 ms and `35 of 60` in 2 ms, detail/season/external id cached (`docs/phase2/android-offline*.png`) |
| Android, after restoring `index.ts` | Debug build reinstalled and launched: the Phase 1 shell renders with the MMKV module in the APK (`docs/phase2/android-shell-after-phase2.png`) |
| IMDb parents guide | **Works on both runtimes.** Chromium: 60 titles, 4 GraphQL requests, `degraded=false`; Android: the same lists, `degraded=false`. The certification fallback never engaged in a live run; its blocked path is unit-tested |

Live timings (milliseconds; cold is the first request for that key):

| Call | Chromium | Android |
|---|---|---|
| `discover/movie` US | 413 / 263 | 847 |
| `discover/movie` GB | 334 | 72 |
| `trending/movie/week` | 309 | 73 |
| `discover/tv` US | 330 | 76 |
| `discover/tv` GB | 318 | 77 |
| `trending/tv/week` | 316 | 182 |
| `movie/{id}` detail | 309 | 74 |
| `tv/{id}` detail | 318 | 178 |
| `tv/{id}/season/1` | 332 | 101 |
| `{kind}/{id}/external_ids` | 0 (cached) | 0 (cached) |
| Every call above, warm | 0 | 0–1 |
| Mature filter, 60 films / 60 shows | 2,457 / 2,952 | 1,925 / 1,561 |
| Same, from the parental cache | 10 / 2 | 10 / 2 |

### 9.4 What is still unverified, and who would own it

1. **Safari/iOS `kv.web`.** `navigator.storage.persist()`, IndexedDB eviction and
   `BroadcastChannel` are exercised in Chromium and in jest (fake-indexeddb), not
   on an Apple browser. Phase 12 owns the device matrix.
2. **The IMDb degradation, live.** Both runtimes reached `api.graphql.imdb.com`,
   so the browser-blocked path shipped untested against the real endpoint. The
   unit test covers the blocked branch (a throwing `fetch` flips `degraded()`,
   everything is kept, nothing is retried). If IMDb later refuses browser
   origins, the certification cap in 12 is already wired behind `degraded()`.
3. **Cache ages beyond their TTL, live.** The runs stayed inside 30 minutes for
   lists and 24 hours for details; "stale bodies keep their real age" is unit
   tested with an injected clock, not measured over a day.
4. **Eviction at the real limits.** The 600/200 caps are exercised with a limit
   of 2 and three bodies. Nothing was run with 600 real bodies.
5. **Airplane mode on Android.** Airplane mode also stops the Metro dev bundle,
   so the offline run rejected every non-loopback destination with `iptables`
   while the bundle stayed reachable over `10.0.2.2`. The app made no TMDb or
   IMDb request during that run (every call was a cache hit). A release APK
   would allow the literal airplane-mode test.
6. **Two windows at once.** Cross-tab `BroadcastChannel` sync is unit tested (two
   `createWebKv` instances, one write, the other reloads it); no live two-window
   run was performed.
7. **`discoverParams` and the search year splitter** (Phase 5's filters and query
   parsing) are not part of this phase and are not implemented yet.

## 10. Phase 3 — Home (measured 2026-12-01)

Chapter 13, section 6.6 and sections 25.1/25.3: the featured pager, the four
shelves, the loading/error/offline states and the backdrop hand-off, drawn on the
Phase 2 data layer. Detail and Discover stay Phase 1 placeholders; Home only
calls the two navigation functions that Phase 4 and 5 will own.

### 10.1 Decisions

| # | Decision | Why |
|---|---|---|
| D52 | `CACHE_ENTRIES` moved out of `config/defaults.ts` into `data/constants.ts` | `storage/kv.ts` only needs the number, and `defaults.ts` reads the credential environment; the split keeps that read out of every module that imports a limit. `check:bundles` now fails if `data/constants.ts` imports `config/defaults` or reads `process.env` (5/5) |
| D53 | The hero pager owns its gesture with React Native's responder (`onMoveShouldSetResponder` + `onResponderRelease`), not a gesture library | A 1-card-per-swipe pager is one axis and one threshold; adding `react-native-gesture-handler` and `reanimated` would be two dependencies for it. The responder declines every move under 10 px, so a tap still reaches the artwork and the pill underneath |
| D54 | Auto-advance is one 1 s interval with a quiet counter of 7, not a 7 s timeout | A swipe during a tick resets the counter instead of racing a restarted timeout, and hiding the page only has to stop the interval (6.6). Measured in §10.3 |
| D55 | Hover regions are a platform adapter (`ui/hoverRegion.ts` / `.web.ts` / `.types.ts`), not `Pressable` | React Native Web's `useHover` locks hover exclusively: entering a nested `Pressable` dispatches `react-gui:hover:lock` and ends the parent's hover, so a card killed the shelf's chevrons the moment the pointer reached them. Pointer-enter/leave on the region's own view has no such rule, and native gets no handlers at all |
| D56 | Shelf chevrons stay mounted and follow the region's hover with an opacity animation | Mounting them on hover put the button under the pointer after the hover had already ended, which flickered. Mount-and-hide also keeps the focus ring honest: `tabIndex` is -1 while invisible |
| D57 | `HomeLoader` runs three independent tasks behind one generation counter | Each shelf paints its own answer, a failed shelf never blocks the other, and a response for a retired generation is dropped rather than overwriting a newer one. The stage guard keeps a cached body from replacing a network answer that landed first |
| D58 | The inline error appears only when **both** suggestion shelves are empty | One shelf that failed while the other painted is not a page-level failure; the Retry pill re-runs the whole request and the cache pass, so a recovered network repaints immediately |
| D59 | The library is read once per revision, keyed by the sum of the three store counters (`storage/revisions.ts`, `home/library.ts`) | The stores are classes, not hooks; a counter read through a zustand selector re-reads them on write and returns the same `Set`/array identities otherwise, which is what keeps the card view-models memoised across a hero tick or a resize |
| D60 | Continue Watching eligibility is `>= 3 s` and `< 95%` watched | 17.9's two edges: below 3 s nothing has really started, and past 95% the title belongs in Watched, not in a resume row |
| D61 | The Install slot is a web-only adapter behind `beforeinstallprompt`, and renders nothing on Android | 13.1/F10 ask for a placeholder "only when applicable"; Android is either installed or a dev build, so the header keeps Search alone there. The button is absent until the browser offers install, and disappears after one prompt |
| D62 | Home publishes the visible slide's blur through `app/backdrop.ts`; a slide without artwork publishes nothing | 13.3/6.5: the previous backdrop should stay until the next one is real, and the store returns the same state object for an unchanged URI so the shell does not re-render |
| D63 | `scripts/phase3-web.mjs` cuts only the two catalogue hosts for the offline run | A Playwright route interceptor also disables the browser's HTTP cache, so aborting everything failed the artwork for a reason the app cannot control. Artwork is allowed to come from cache; the assertion that matters is that no list request leaves the page |

### 10.2 Numbers

| Measure | Phase 2 | Phase 3 |
|---|---|---|
| Tests | 203 in 20 suites | 226 in 21 suites (+23) |
| Home orchestration (`src/home`) | — | 612 lines in 5 files |
| Cards, shelf and pager (`src/ui`) | — | 884 lines (PosterCard 151, Shelf 215, HeroCard 234, HeroPager 284) |
| Home page | 71 lines (placeholder) | 203 lines |
| Smaller new modules | — | `backdrop` 19, `install` 3 files 60, `useAppActive` 21, `data/constants` 13, `storage/revisions` 30, `hoverRegion` 64 |
| New test source | — | 437 lines, 23 tests |
| Acceptance script | `phase1:web`, 48 checks | `phase3:web`, 50 checks |
| Web release export | 28 files, 7.10 MiB (JS 740 KB) | 28 files, 7.2 MiB (JS 810 KB) |
| Android release export | 27 files, 8.15 MiB | 27 files, 8.3 MiB |
| `expo-doctor` | 20/20 | 20/20 |
| `check:bundles` | 4/4 | 5/5 |

The web bundle grew by 70 KB because Home is now the first page that actually
imports the data layer; the Android bundle grew by 0.15 MiB for the same reason.
No dependency was added in this phase.

### 10.3 Verified on each runtime

| Runtime | What was actually done |
|---|---|
| Chromium (Playwright, channel `chrome`) | `phase3:web`, 50/50 checks: layout at 390x844, 820x1180, 1280x800 and 1920x1080 (hero 358x384 / 692x440 / 984x520 / 1280x560, cards 132x246 / 148x270 / 168x304 / 184x328, headings 20/700 and 22/700, gutters 16/24/32/84, 14 cards per shelf, 0 px horizontal overflow); a left swipe moves exactly one slide (16 → −354); no move on a swipe that starts on the pill; auto-advance 1 → 2 after seven quiet seconds; a hidden document stays on slide 2; hover pauses the banner; hero chevrons appear at both edges and advance one slide; shelf chevrons appear, page by 80% of the visible width (0 → 787) and stop at the edges; the first Tab stop is the navigation; Enter on a card opens Detail; Escape returns; the hero artwork opens Detail; Watch Now opens the player for a film; a vertical wheel scrolls the page and leaves the shelf at 0; a horizontal wheel scrolls the shelf; Install appears only with the browser's offer; seeded stores give Continue Watching (2 entries, show labelled `S1E2 · 12 min left`) and Your Saved (2, newest first) with the eye badge; shelf order is fixed; offline reload paints both shelves from cache in 341–387 ms with no catalogue request and no error card |
| Chromium, idle | 0 DOM mutations in 5 s with the pointer over the banner (a slide transition is the only mutation source: 340 in 6 s, 245 of them inside the pager, 0 inside any shelf strip) |
| Chromium, navigation | 84 catalogue requests for the first Home; still 84 after Discover → Home, so a remount re-reads the cache and refetches nothing (13.2 item 8) |
| Android (Pixel_6, x86_64, debug build installed and launched) | Hero 5 slides, both suggestion shelves with 14 titles, ratings, artwork; touch swipe advanced exactly one slide per gesture; page scroll and shelf pan measured below; a card tap opened Detail and Back returned to Home; no React Native warning or error in logcat; the Install slot is absent |
| Android, warm start | Force-stop then relaunch: hero in 7 ms and 10 ms, both shelves in 13 ms and 20 ms (against 622 / 3,108 / 3,693 ms on the first cold run) |
| Android, backgrounding | Backgrounded for 13 s: the slide was unchanged on return (`The Rookie` → `The Rookie`), then advanced one slide 9 s after the app was active again |
| Android, gestures | Diagonal drag (700 px left, 450 up) over the movies strip: the page scrolled 530 px and the strip's first card stayed at x=42. Mostly-horizontal drag (650 px left, 100 up): the strip paged (card 0 → card 2 at the left edge) and the page's y did not move |

Live timings (milliseconds):

| Measure | Chromium 1280 | Android cold | Android warm |
|---|---|---|---|
| Hero, five slides | 349 | 622 | 7–10 |
| Suggested Movies (14) | 1,827 | 3,108 | 13–20 |
| Suggested TV Shows (14) | 1,948 | 3,693 | 13–20 |
| Cached repaint (offline reload) | 341–387 to 14 cards | — | 13–20 |

Screenshots: `docs/phase3/home-390x844.png`, `home-820x1180.png`,
`home-1280x800.png`, `home-1920x1080.png`, `hero-swiped-390x844.png`,
`hero-hover-1280x800.png`, `shelf-paged-1280x800.png`,
`home-library-1280x800.png`, `home-offline-1280x800.png`, and on the device
`android-home.png`, `android-hero-swiped.png`, `android-scrolled.png`,
`android-detail.png`, `android-warm-start.png`.

### 10.4 What is still unverified, and who would own it

1. **Continue Watching and Your Saved, live on the device.** The emulator's
   stores were empty (nothing has been played or saved yet), so the shelves were
   verified in Chromium with seeded stores and in the 23 unit tests; their
   absence on the device is 13.1's "only when something is resumable". Phase 4/6
   will produce real entries.
2. **The real PWA install dialog.** Chrome only fires `beforeinstallprompt` for
   an installable site over HTTPS with a service worker, which a Metro dev server
   is not, so the header path was exercised with a synthetic event. The manifest
   half is Phase 1's and is unchanged.
3. **iOS and Safari.** The responder pager, the hover adapter and the install
   adapter are all unmeasured on Safari and on a physical iPhone; Phase 12 owns
   the device matrix.
4. **Windows wider than 1920.** The layout is centred on `maxContent` from 1280
   up, and 1920 is the widest window measured.
5. **arm64.** The debug build was x86_64 only, as in Phases 0–2.
6. **The backdrop dissolve during a slide change** was observed on both runtimes
   but not frame-measured; the fade duration is `motion.hero` from the tokens.
7. **A stale-while-revalidate refresh older than 30 minutes.** The runs stayed
   inside the list TTL, so the network-replaces-cache path is unit tested (stale
   response, newer request, retired generation) rather than measured over time.
## 11. Phase 4 — Detail (measured 2026-12-02)

Chapter 15 (with 6.4, 6.5 and 17.9) and section 25.3: every Home card now opens a
Detail page — artwork header with Back and Save, title block, Play/Save, About and
Episodes tabs, season chips, episode rows with their watched eyes, the save toast,
the open/close motion, and the desktop two-column page whose poster column sticks
while the rest scrolls. The player is still the Phase 3 stub, now showing the
episode and the queue; Discover remains Phase 1's placeholder.

### 11.1 Decisions

| # | Decision | Why |
|---|---|---|
| D64 | Detail is split the way Home is: pure formatters in `detail/detailData.ts`, a generation-guarded `DetailLoader` with a separate season guard, `useDetail` for store reads, revision-keyed `detail/library.ts` | Formatting and every race are tested without a renderer (17 tests, 8 of them loader races/failures/dispose). The season answer carries its own guard so a slow S2 cannot land on S3, and a retired page cannot overwrite a new one |
| D65 | `DetailTarget.preview` carries what the tapped card already knows — title, meta, backdrop, blur, poster — and the page paints it on the first frame | 15.3 asks the page to open on the title whose card was tapped; a deep link or a refresh has no preview and paints from the loader instead (the `?tab=` case in `phase4:web` is exactly that path) |
| D66 | The opening season is the first season with episodes, preferring season 1; specials stay a chip but are never auto-selected | 15.2's "first season that has episodes", and the reference app opens every show on S1. `defaultSeason` is one pure function with the empty/only-specials cases in tests |
| D67 | `PlayerTarget.next` is the whole rest of the season, and the target carries `title`, `posterPath` and `episodeName` | 15.3 item 4 and 8.2: tapping S2E5 queues the 8 episodes after it (measured on the device: "19 more episode(s) queued" for a 20-episode season). `pathForRoute` ignores the new fields, so the URL stays `/movie/1` |
| D68 | Detail renders inside the shell's content area, and every tab page gets `isFocused = tab === … && !detail && !player` | 25.2 keeps the sidebar visible at expanded+, which means Detail is a layer inside the content column, not over the window. The focus flag is what stops the hero behind it: it pauses the pager and un-publishes Home's backdrop, and Home republishes on focus |
| D69 | The desktop poster column sticks through one `Animated.event` scroll value and a clamped interpolation (`start = headerH − safe.top`, `travel = rowHeight − columnHeight`), with no React state per frame | A sticky column without a React render per scroll frame: the interpolation is native-driven and the column stops exactly at the row's end. At 1280x800 `travel` is 620 px and the poster went 576 → 16 while the title went 576 → −44 |
| D70 | Episodes are a two-column grid from expanded (same 78-high rows, `flexBasis: 48%`) and one column below it | 25.3's desktop detail; the rows keep their still and eye positions, so the grid is a layout switch rather than a second component |
| D71 | The save toast is the shared Shell `Toast` (black 50 %, top, inset past the sidebar), not the reference's white bottom pill | 6.4 is the app's toast and Phase 1 already ships it; a second toast style for one message would split the design system. Copy is "Saved to Watch Later" / "Removed from Watch Later" |
| D72 | Tabs and season chips set `aria-selected` explicitly next to `accessibilityState` | React Native Web 0.21 emits `aria-checked` for `checked` but nothing for `selected` on a `View` with `role="tab"`, so neither a test nor a screen reader had the state to read |
| D73 | Prefetch is a real seam (`detail/prefetch.ts`, a no-op with `void target`), called when a page opens (movie, or tv S1E1) and after every season answer | The acceptance note says prefetch stays stubbed until Phase 7; the call sites are what Phase 7 needs, and the tests assert they happen (including "not called for a dropped response") |

### 11.2 Numbers

| Measure | Phase 3 | Phase 4 |
|---|---|---|
| Tests | 226 in 21 suites | 243 in 22 suites (+17) |
| Detail data layer (`src/detail`) | — | 420 lines in 5 files (DetailLoader 141, detailData 158, useDetail 56, library 42, prefetch 23) |
| Detail views (`src/ui`) | — | 522 lines (DetailSections 266, DetailHeader 256) |
| Detail page | 71-line placeholder | 523 lines |
| Shell, nav, Home, images, icons, Pill | — | +119 −51 in 6 files |
| New test source | — | 353 lines, 17 tests |
| Acceptance script | `phase3:web`, 50 checks | `phase4:web`, 71 checks, 641 lines |
| Web release export | 28 files, 7.2 MiB (JS 810 KB) | 28 files, 7.3 MiB (JS 843 KB) |
| Android release export | 27 files, 8.3 MiB | 27 files, 8.4 MiB |
| `expo-doctor` | 20/20 | 20/20 |
| `check:bundles` | 5/5 | 5/5 |

The web JS grew 33 KB for the whole page and its loader. No dependency was added
and no `any` was introduced.

### 11.3 Geometry (Chromium, measured)

| | 390x844 | 820x1180 | 1280x800 | 1920x1080 |
|---|---|---|---|---|
| Header | 390x460 | 740x520 (rail 80) | 1048x560 (sidebar 232) | 1600x560 (sidebar 276) |
| Body width | 390 | 740 | 984 | 1120 (max) |
| Title | 30/700 | 30/700 | 36/700 | 36/700 |
| Play / Save | 48 high, Save 140 | 48 high, Save 140 | 48 high, Save 320 | 48 high, Save 320 |
| Rating card | 88, under About | 88, under About | 88, in the poster column | 88, in the poster column |
| Poster | full-bleed | full-bleed | 320x480 | 320x480 |
| Episode rows | 1 column, 78 high | 1 column | 2 columns, 310 wide | 2 columns |
| Still | 104x62 | 104x62 | 104x62 | 104x62 |
| Horizontal overflow | 0 | 0 | 0 | 0 |

Sticky: at 1280x500, scrolled to 620 px, the poster held at y=16 while the title
moved from 576 to −44 (the poster's column is 620 px shorter than the row, so it
stops there rather than sliding past).

### 11.4 Verified on each runtime

| Runtime | What was actually done |
|---|---|
| Chromium (Playwright, channel `chrome`) | `phase4:web`, 71/71: layout at all four sizes (header, body, title, meta, cert chip, overview, genres/released/rating, rating card 88, Play 48, Save 140/320, 0 px overflow); a film has About only, a show has About + Episodes; two columns at 1280/1920 with the poster at 320x480, the title at 616/868 and the rating card in the poster column; the poster column sticks (576 → 16); the backdrop is the open title's artwork; opening lifts 24 px with a fade; the tapped card's title is on screen immediately; Save → "Saved" + "Saved to Watch Later", header Save → "Save" + "Removed from Watch Later"; Play opens `Player · movie/…`; closing the player returns to the same page; closing fades (opacity 1 → 0.36 sampled before unmount); Back and browser Back both return to `/`, while a card tap pushes `/movie/<id>`; a show opens on Episodes, Specials + S1–S5 chips with S1 selected, "Pilot (1)" with "S1E1 · 59 min", TV-MA chip; a chip loads 13 rows; S2E5 queues 8; the page survives the player with its season; Watch plays S2E1; About shows the show's genres and release date; `?tab=about` opens a deep-linked show on About; seeded stores give eyes on finished episodes only; the desktop list is a 2-column grid of 78-high rows; the still is 104x62, the poster `w500`, the wide backdrop `w1280`; no console or page errors |
| Chromium, deep link | A direct `?tab=about` load (no `preview`) paints from the loader: the title, the tab and the About rows are all there |
| Android (Pixel_6, x86_64, debug build installed and launched) | The APK on the emulator predated the Phase 2 native modules and died in `NitroModules` ("Failed to get NitroModules"); rebuilt and reinstalled (35 s, 19 tasks) and it ran. Live: a film opened from Home with its title, "2026 · 8.4 · 2 h 25 min", PG-13, overview, Play/Save, About, genres "Science Fiction · Action · Adventure", released "29 Jul 2026", the 8.4 card; Save → "Saved" + "Saved to Watch Later", and Home behind it grew a "Your Saved" shelf; after force-stop and relaunch both the shelf and the page's "Saved" state were still there, and header Save → "Removed from Watch Later" removed it; Play opened the stub for `movie/969681`; Back returned to Detail; a show opened on Episodes with TV-14, S1–S5 chips, "Pilot (1)" / "S1E1 · 43 min"; Season 2 loaded "Impact (1)" / "S2E1 · 42 min"; tapping it opened `Player · tv/79744 · S2E1` with "19 more episode(s) queued"; Back kept the page on season 2; Back again returned to Home; no React Native warning or error in logcat |

Live timings (milliseconds, Android): first open of an un-cached film 872; the
same film again 3 (KV cache); a show 186 with its season (8 episodes) in 195
alongside. Warm Home after the change: shelves in 10–11 ms.

Screenshots: `docs/phase4/detail-390x844.png`, `detail-820x1180.png`,
`detail-1280x800.png`, `detail-1920x1080.png`, `detail-about-390x844.png`,
`detail-episodes-390x844.png`, `detail-episodes-season2-390x844.png`,
`detail-episodes-1280x800.png`, `detail-episodes-1920x1080.png`, and on the
device `android-detail.png`, `android-saved.png`, `android-episodes.png`,
`android-season2.png`, `android-home-saved.png`.

### 11.5 What is still unverified, and who would own it

1. **The open/close motion on the device.** The 24 px lift and the fade are
   measured in Chromium (opacity samples 1 → 0.36 before unmount) and driven by
   the same `Animated.timing` with the native driver on Android, but no frame
   trace was taken there.
2. **"This season has no episodes yet."** Every show measured has episodes, so
   the toast behind Play's empty-season guard was not reachable; the guard and
   the toast are covered by reading, not by a run. A seeded show in Phase 5/6
   can force it.
3. **iOS and Safari.** The sticky interpolation, the `aria-selected` fix and the
   native-driver animation are unmeasured on Safari and on a physical iPhone;
   Phase 12 owns the device matrix.
4. **Windows wider than 1920 and shorter than 800.** The two-column threshold and
   `travel` are measured at 1280x500/800 and 1920x1080 only.
5. **arm64.** The debug build was x86_64 only, as in Phases 0–3.
6. **The real prefetch.** `detail/prefetch.ts` is the no-op seam Phase 7 fills;
   the tests assert the calls, not a warmed player.
7. **A season long enough to need virtualization.** 20 rows (The Rookie S2) and
   13 (Breaking Bad S2) render in one pass; nothing was measured past that.

## 12. Phase 5 — Discover (measured 2026-12-02)

Chapter 14 (with 6.4, 6.5 and 17.9) and section 25.3: the catalogue browser —
the field and its Filter button, the five filter groups in a spring sheet on touch
and an anchored popover on a desktop window, the ranked default view, the filtered
view and TMDb-relevance search, and the endless grid whose column count follows
the window and that loads its own next page. Discover was Phase 1's placeholder
until now.

### 12.1 Decisions

| # | Decision | Why |
|---|---|---|
| D74 | Discover is split the way Home is: pure `discover/filters.ts` and `discover/discoverData.ts`, a generation-guarded `DiscoverLoader`, `useDiscover` for store reads, and a revision-keyed `discover/library.ts` | Every filter, request and ranking rule is tested without a renderer (19 tests, 7 of them loader/append races). A query change retires the old page instead of letting it land on the new one |
| D75 | The grid is a wrapping `View` inside the page's `ScrollView`, columns from the existing `gridColumns()` (2/4/6/8), card height `width x 1.5 + 58`; no FlashList | 14.2 asks for a page of cards that reflows; a second list library would own the scroll and fight F23's own loading trigger. The card height is the 2:3 art plus the title and meta lines measured in 14.2 |
| D76 | The query lives raw in the nav store and reaches the loader as typed; `splitQueryYear` strips a trailing four-digit year for TMDb, while the field keeps the whole text | 14.4: the typing rule is presentation (the field shows `snow bride 2013`), the request is data (`query=snow bride` + the year filter). The empty state quotes the split text, not the number |
| D77 | Draft filters live in the page; the panel edits the draft; Reset resets the draft; Show results applies and closes. The popover opens on `inputMode === 'mouse'` at expanded/large, the sheet otherwise | 14.6's sheet is a draft until Show results, and the reference's Reset keeps working before applying. Touch keeps the spring sheet from Phase 1's patterns; a pointer-fine window gets the anchored popover with the panel fully inside 360x652 |
| D78 | Search is TMDb relevance order and applies only kind, year and the mature filter; the filtered view uses `rankWith`; the default view uses `rankFeeds` with Home's market and trending bonuses, and Top rated/Newest only reach page 1 | 14.4: a search is the catalogue's relevance, a filter is a ranking. 14.5's Top rated and Trending are the first screen only — page 2 asks for Popularity again. A year pill and a typed year are inclusive ranges (`2010s` = 2010–2019), and the typed year wins when both are present |
| D79 | `DiscoverLoader.more()` does nothing while busy, after the last page, or while an error card is showing; a failed append keeps the page on screen and surfaces the message | 14.2: a dead network must not hammer itself, and a page that is already painted should not empty because page 3 failed |
| D80 | The Filter button gains an `active` prop (white fill, black glyph) plus the accent dot, and the field's radius is 23 (`size.control / 2`) | 14.1's pill field and F20's active dot; 4.3's control height |
| D81 | The mature filter's IMDb burst can answer 429 or fail CORS; the app degrades to TMDb's own results instead of dropping the page, and `phase5:web` filters those resource errors out of the console check | 12's degradation rule. The acceptance run on a fresh browser fires 80 `external_ids` lookups in one burst and TMDb rate-limits them; the page itself never failed |

### 12.2 Numbers

| Measure | Phase 4 | Phase 5 |
|---|---|---|
| Tests | 243 in 22 suites | 262 in 23 suites (+19) |
| Discover data layer (`src/discover`) | — | 686 lines in 4 files (discoverData 358, filters 135, DiscoverLoader 115, useDiscover 78) |
| New views (`src/ui`) | — | 317 lines (FilterPanel 168, GridCard 149) |
| Discover page | 71-line placeholder | 398 lines (+296 −33) |
| Shell, nav, Page, RoundButton | — | +38 −4 in 3 files |
| New test source | — | 344 lines, 19 tests |
| Acceptance script | `phase4:web`, 71 checks | `phase5:web`, 71 checks, 664 lines |
| Web release export | 28 files, 7.3 MiB (JS 843 KB) | 28 files, 7.3 MiB (JS 868 KB) |
| Android release export | 27 files, 8.3 MiB | 27 files, 8.3 MiB |
| `expo-doctor` | 20/20 | 20/20 |
| `check:bundles` | 5/5 | 5/5 |

The web JS grew 25 KB for the whole page, its panel and its card. No dependency
was added and no `any` was introduced.

### 12.3 Geometry (Chromium, measured)

| | 390x844 | 820x1180 | 1280x800 | 1920x1080 |
|---|---|---|---|---|
| Title | 34/700 | 34/700 | 34/700 | 34/700 |
| Gutter | 16 | 104 (rail 80) | 264 (sidebar 232) | 316 (sidebar 276) |
| Filter button / field | 16 / 70, field 304 wide | 104 / 158, field 638 | 264 / 318, field 640 | 316 / 370, field 640 |
| Field height | 46 (pill) | 46 | 46 | 46 |
| Columns | 2 x 173 | 4 x 164 | 6 x 150 | 8 x 176 |
| Card height | 318 | 304 | 283 | 322 |
| Horizontal overflow | 0 | 0 | 0 | 0 |

The popover is 360 wide and 652 high at 1280x800, hanging under the button
(top 114 against the button's bottom 106). The sheet was measured on the device:
five groups (3, 6, 6, 4, 3 options at rest), the footer above the tab bar, and
the page behind dimmed. Auto-load fills a short page at 1920 from 20 to 59 cards
without scrolling, then stops; the 390 grid went 40 → 80 cards on scroll.

### 12.4 Verified on each runtime

| Runtime | What was actually done |
|---|---|
| Chromium (Playwright, channel `chrome`) | `phase5:web`, 71/71: layout at all four sizes (title, gutter, button and 640 field, 46 pill, columns 2/4/6/8, chips and stars on every card, 0 px overflow); a pointer-fine 1280 window opens the anchored popover (360x652, card top 114 against button bottom 106) and applies Drama (18) + Rating 7+ + Popular, the grid reloads with `with_genres=18` + the year floor and the button turns white; a coarse 390 window opens the sheet, "See more" expands genres to 14 and "See less" folds them; Reset restores every group; typing `the bear` sends one page-1 search 320 ms after the last keystroke, Enter searches at once and drops the keyboard, the results are the searched title, the typed year `the office 2005` is a filter and not text, `the bear 1999` yields the empty state with typographic quotes; the placed grid opens Detail (`/tv/79744`), the page fills its own next page below 1200 px and stops, a dead network shows one error card and its tap retries; Home's search button opens Discover with its field focused; no console or page errors outside the expected TMDb resource noise |
| Chromium, deep-free cache | Swiping to the bottom of a search loads page 2, then page 3, without a reload |
| Android (Pixel_6, x86_64, debug build installed and launched) | The APK predated this phase; rebuilt (assembleDebug) and reinstalled, and Discover works: the field and its 48 button, the 2-column grid with chips and stars, the spring sheet with all five groups and its footer inside the window, Drama + Show results reloads the grid as shows, `the bear` searches with the field's accent border and the keyboard, pages 1–3 fill on scroll, and a card opens The Bear's Detail (`/tv/136315`, TV-MA) with season 1's 8 episodes; no React Native warning or error in logcat |

Live timings (milliseconds, Android): the first default page 1409; the filtered
Drama page 1578; a search page 646 (6 titles) then page 2 in 939; warm hits are
6–10 (the page cache) and the cached Detail 2. With Genre Drama the ranker
returned 17 shows and 3 films at 390 in Chromium: 14.4's ranking is global, so
popular shows outrank films, exactly as the reference app behaves.

Screenshots: `docs/phase5/discover-390x844.png`, `discover-820x1180.png`,
`discover-1280x800.png`, `discover-1920x1080.png`, `discover-sheet-390x844.png`,
`discover-popover-1280x800.png`, `discover-search-390x844.png`,
`discover-empty-390x844.png`, `discover-error-390x844.png`, and on the device
`android-discover.png`, `android-filter-sheet.png`, `android-filtered.png`,
`android-search.png`, `android-scrolled.png`, `android-detail.png`.

### 12.5 What is still unverified, and who would own it

1. **iOS and Safari.** Every geometry and gesture figure above is Chromium; the
   popover's `inputMode` check and the sheet's spring motion are unmeasured on
   Safari and on a physical iPhone. Phase 12 owns the device matrix.
2. **The keyboard and Enter on the device.** Enter was pressed on the emulator and
   the page stayed usable, but the keyboard's slide-down was not sampled there;
   it is measured in Chromium only.
3. **The 429 degradation under a real burst.** The mature lookup fires 80 IMDb
   requests and TMDb can rate-limit them; the Chromium run saw no 429, so the
   degrade path is covered by reading and by the unit tests, not by an observed
   burst.
4. **The decade range and a typed year together.** The year precedence is
   measured (`the office 2005` filters 2005, `the bear 1999` is empty); a `2010s`
   pill combined with a typed 2015 is unit-tested only.
5. **Windows other than the four measured sizes.** The popover's 360x652, the
   column maths and the auto-fill threshold are measured at 390x844, 820x1180,
   1280x800 and 1920x1080; a short 1280x500 window was not run for Discover.
6. **arm64.** The debug build was x86_64 only, as in Phases 0-4.

## 13. Phase 6 — Settings (chapter 18, section 25.3)

### 13.1 Decisions

- **D82 — Pure data layer.** Settings data lives in `src/settings/languages.ts`
  (72 languages, `normalize`, `displayName`, `codeForName`, `stripQualifier`,
  `shortName`, ported from `reference/Swift/src/languages.rs`) and
  `src/settings/settingsData.ts` (picker titles/hints/options, `pickerIndex`,
  `applied`, `rowValue`, `restoredRecommendation`) — all testable without a
  renderer.
- **D83 — Pickers.** A spring `Sheet` (existing component) on touch and compact;
  an anchored `Popover` (width 320) only when `inputMode === 'mouse'` and bp is
  expanded or large. Sheet height capped at `min(0.72h, 54 + 40 + rows*50 + 16 + 82 + safe.bottom + 8)`;
  rows 50 high, inset 16, accent + check on the selected row. The popover flips
  above the anchor when there is no room below.
- **D84 — Immediate apply.** Picker values apply on pick and close the menu;
  there is no Show-results step on this screen. The restore row resets all five
  recommendation values only.
- **D85 — Animations wire (F54).** The Animations switch writes `useMotionStore.setAnimations`
  on update, replace and hydration, so every `Reveal`/`Sheet`/`Popover` reads it.
- **D86 — Recommendation reloads.** `useHomeData` and `useDiscover` depend on
  `cfg`, `market` and `blockMature`, so changing any of them re-runs both
  loaders; the mature toggle reloads both.
- **D87 — Honest phase gating.** Streaming sources reports `Unavailable · core <hash>`
  (runtime is Phase 7, F55); App updates reports `Version 1.0.0` (EAS/GitHub/SW
  arrive in Phase 10).
- **D88 — Hidden Engine Lab.** Seven taps on the version line within 1500 ms open
  `src/engine/lab.tsx`, which lists the Phase 0 measured provider matrix from
  `core/providers.allowlist.json` and `core/out/providers.manifest.json` (28
  providers, 1 allowed on web). No URL; the nav store's `lab` flag drives it and
  Esc/Back closes it. Web adds Copy JSON.
- **D89 — Web notes.** The honest persistence note and Copy diagnostics
  (clipboard via `navigator.clipboard`) ship only on web; native hides them.
- **D90 — Switch target.** The switch is 46x28 with 8 px vertical hit-slop (44 high)
  per 25.5; the row lays out rather than toggling, so a tap on the web does not
  double-fire.

### 13.2 Geometry (measured in Chromium)

Body column capped at 720 and centred: 358 at 390x844, 692 at 820x1180, 720 at
1280x800 and 1920x1080. Group heights: CONTENT 138 (76 + 62), LANGUAGES 126
(2x62 + border), RECOMMENDATIONS 312 (5x62 + border), APPEARANCE 62, SYSTEM 126.
Section label 11/600/1.4, title 34/700 (41 high), restore pill 48, sheet at most
72% of the window (583 of 844), popover 320. The Engine Lab lists 28 providers.

### 13.3 Verified

- `phase6:web`: 93/93 in Chromium at 390x844, 820x1180, 1280x800 and 1920x1080
  (layout, groups, rows, switches, sheet, popover, pickers, persistence, recommendation
  reloads, restore, animations on/off, seven-tap Lab, diagnostics copy, no console errors).
- `jest`: 279 tests / 24 suites pass (17 in `settings.test.ts`).
- `tsc --noEmit`: 0 errors. `expo lint`: 0 errors. `expo-doctor`: 20/20.
- `check:bundles`: all claims hold. Web export: 28 files, 7.3 MiB.
- Android debug build (x86_64) installed and launched; Settings, the quality sheet
  and its options verified on the emulator; logcat clean of app errors.
- Screenshots in `docs/phase6/`.

### 13.4 Still unverified

1. iOS and Safari: popover `inputMode`, sheet spring motion, seven-tap timing.
2. Physical device touch behaviour and the keyboard.
3. arm64 debug build.
4. The 429 degradation path (unit-tested only).

## D32 | Phase 7 engine runtime landed: platform adapters, normalize, capability, runtime fan-out, prefetch, status Ready

- Added `src/platform/http(.web).ts`, `crypto(.web).ts` following insets convention.
- `src/engine/normalize.ts` ports qualityFromUrl, dedupeKey, audioHints, scoreSource, parsePlaylist, extensionType with unit tests.
- `src/engine/capability.ts` allowlist/platform gating and suitability.
- `src/engine/runtime.ts` loads portable core, fans out providers (cap 8, 12s budget, 8/6s per-provider timeout), first-batch emit at 720p or 700ms, cancellation, circuit breaker, 10-min cache, in-flight dedupe.
- `src/detail/prefetch.ts` now calls resolve.
- `engineValue()` returns `Ready · N providers`.

## 14. Review fixes: the mature filter, CI and the release path (measured 2026-12-04)

### 14.1 The mature filter did not filter anything on the web

Reported: with "Block mature content" on (its default), Discover listed Breaking
Bad. Reproduced, with the cause measured:

| Check | Result |
|---|---|
| IMDb parents guide for `tt0903747` (Breaking Bad) | `NUDITY` = **Moderate**, so `blocks()` should have removed it |
| IMDb GraphQL from the exported web build | every request `net::ERR_FAILED`, "No 'Access-Control-Allow-Origin' header" — the endpoint refuses browsers |
| What the app did | the first blocked lookup set `degraded()`, `keep()` then kept every title, and the setting had no other effect |

### 14.2 First attempt: the certification cap on every list

`certification.lte` is applied by TMDb itself, so it needs no CORS. Measured
with the app's own token: `discover/tv` popular, floor 7.0, 150 votes contains
**1396 Breaking Bad**; the same query with `certification_country=US&certification.lte=TV-14`
does not, and still answers a full page of 20. Breaking Bad's US
`content_ratings` entry is `TV-MA`. Applied to Home and Discover lists and
verified in the browser (50 cards, 16 of 16 list requests capped, notice shown).

### 14.3 Removed from the web at the user's request

The cap was **too limiting**: it also drops every title with no US rating — most
of the non-US catalogue — so the web grid lost far more than it gained. The
filter can never run in a browser either, so the toggle had no effect there.
Decision: **the web build has no mature filter** — no toggle, no cap, no notice.

Removed, with nothing left behind:

| Removed | Where it was |
|---|---|
| `cappedParams` / `CERTIFICATION_CAP` / `CERTIFICATION_COUNTRY` | `data/tmdb/requests.ts` — `heroRequest` is back to its own `HERO_CERTIFICATION` (10.3), unchanged |
| `cappedList` and the `capped` branches (lists, trending) | `discover/discoverData.ts`, `home/homeData.ts` — lists and weekly trending are complete again |
| the one-line notice, `MATURE_NOTICE`, `matureUnavailable`, `styles.notice` | `pages/DiscoverPage.tsx`, `discover/useDiscover.ts` |
| `subscribe()` on the filter + `useSyncExternalStore` | `data/mature.ts`, `discover/useDiscover.ts` |
| the capped-list tests and the subscribe test | `__tests__/{home,discover,mature}.test.ts` (back to 296 tests) |
| `MATURE_HINT_WEB` and the web sub-line | `pages/SettingsPage.tsx` |

The single rule is `canBlockMature` in `config.ts`: `storage/settings.ts`
defaults and decodes `blockMature` to `false` on the web, and SettingsPage does
not render the row there. Android is untouched: IMDb's guide, the toggle,
`degraded()` as before.

Verified in the exported build through Playwright at 390x844: Settings has no
mature row (`setting-mature` absent, autoplay still present, no hint text);
Discover paints 50 cards, makes 22 list requests with **no certification cap**,
requests the weekly trending lists again, makes **0 IMDb requests**, and shows no
notice. The only capped requests left are the hero's own four (2 markets x 2
kinds), which predate the setting.

### 14.4 The review's other findings (unchanged by 14.3)

| Finding | What changed |
|---|---|
| No CI | `.github/workflows/ci.yml`: `npm run format:check`, `tsc --noEmit`, `expo lint`, `jest --coverage`, `expo export --platform web` on every push and PR |
| No release path | `eas.json` (development/preview/production), `docs/release.md`, `store/listing.md`, `docs/privacy.md`; the README states what exists and that EAS holds the keystore |
| Docs drift | README stack line (no Expo Router, no Reanimated/Gesture Handler), `AGENTS.md` routing rules, `WEB_ORIGIN` read from the runtime origin, architecture 28.1's build command, the `phase*:web` note above |
| Prebuilt core needed network to rebuild | `core/README.md` records what is pinned and why `core/out` is committed; `npm run core:verify` fails when the bundle, manifest and pin disagree (offline: 24 providers, 228 KiB) |

### 14.5 Verified, and what is not

`prettier --check`, `tsc --noEmit`, `expo lint`, 296 jest tests in 27 suites
and `core:verify` pass, and the 36-check `scripts/regression-ui.mjs` harness
passes. Limitations: Android was not re-run for this change (the filter code is
unchanged apart from its docstring); `degraded()` now has no consumer again
(Android-only behaviour with no UI, as before this review); `expo-doctor` was not
run; the hero keeps its PG-13 / TV-14 cap (it predates this change).

## 15. Cosmetic polish: the desktop window, motion and touch (2026-12-05)

### 15.1 The desktop window

- **Centre titles.** `PageTitle` takes `center`: at medium and up the title is
  centred in the content area and the actions stay pinned to its right edge, so a
  wide action cluster cannot push the title off centre (6.4, 25.3). Home keeps
  its Install/Search cluster at the right as before; Discover centres its filter
  and field under the centred title; the Home and Settings titles are centred
  too. Compact keeps the reference's left alignment exactly.
- **Glass.** The web's sidebar, tab bar, sheet and popover read the artwork
  through them: 66-90 % instead of the native tab bar's near-opaque 95 %
  (`glass` in tokens is now a web-only palette). Native keeps the reference
  alphas, so the Android tab bar does not change.
- **Pages.** A tab switch fades and lifts the new page in over `motion.slow`
  (`TabLayer`), instead of cutting between panes; animations off still lands in
  one frame.

### 15.2 Motion

- **Detail.** Opening is a lift-and-fade plus a 1.5 % scale; closing runs the
  same animation backwards before the page unmounts. Back, Esc and the page's
  own Back button all go through `close`, which unregisters its closer before
  `handleBack` so the close cannot swallow itself (7.1, 25.5).
- **Posters.** A pointer leaving a card eases back from 1.03 to 1 over
  `motion.fast` instead of snapping, and an interrupted hover restarts from
  the size it had reached.
- **No clipping.** The shelf strip is 12 px taller than its cards and inset 6 px
  at each end, with the negative margin and chevron offset keeping the heading,
  the cards and the page buttons exactly where they were: a hovered 1.03 poster
  has room inside the scroll view instead of losing its top 4 px.
- **Search field.** The browser's blue text selection is replaced with a soft
  white (`selectionColor` #FFFFFF4D, a white caret) that matches the field.

### 15.3 Touch

- Compact windows (the mobile layout, even in a browser reporting a mouse) have
  no shelf page buttons: the strip is a native horizontal scroller, so it is
  swiped under a thumb exactly like the app. Medium and up keep the round
  buttons on a mouse; the hero keeps its own rules.

### 15.4 Verified

- Android, Pixel_6 emulator: Settings still shows "Block mature content" on,
  "Uses IMDb's Sex & Nudity rating: hides anything rated moderate or higher",
  and the log shows the filter keeping titles (`kept 17 of 20`).
- Export + Playwright: 47/47 in `scripts/regression-ui.mjs`, including the
  closing fade (opacity 0.91 after 110 ms, gone once it ends), the three
  centred titles at 1440 (765 = the content centre), Discover's centred
  filter/field, the sidebar's 0.66 alpha, the unclipped hovered card (567 vs
  strip 566), its 1.03 scale and 17 in-between frames easing back to 1.000,
  and 390x844 touch with no page buttons, swipeable strips and a left-aligned
  title.
- `prettier --check`, `tsc --noEmit`, `expo lint` and 296 jest tests pass.

---

## 16. Window redesign, the desktop titles and the field's focus ring

**Windows.** The Settings pickers and the filter window no longer use an
anchored popover or the near-opaque sheet; `ui/Popover.tsx` is gone and
`ui/Sheet` draws one window with two variants.

- **Float** — every Settings picker, and the filter window at medium and up:
  a dynamically scaled card in the middle of the content area, dark grey at
  75 % (`floating.surface` #1B1B21BF), frosted over the page behind it
  (`backdrop-filter: blur(32px) saturate(160%)` on the web), with no border
  and no blue edge or glow. It is 520 wide at a wide window and the width
  minus 48 at a phone (clamped 260–520), capped at 80 % of the height (720),
  and enters with a spring scale from 0.94.
- **Sheet** — the compact filter window: full width, its content in the same
  place and size, now ending above the floating tab bar (82 px + the safe
  inset) so the dimmed bar stays visible instead of disappearing under the
  card's bottom.

**Frost.** The 75 % surface alone let the page read through the window, which
looked like misaligned text. The card now blurs what it is over, a real
`backdrop-filter`. React Native has no backdrop blur on Android or iOS without
a native module, so the web gets the frost and the grey surface carries the
window on a device.

**Page backdrop.** A refreshed Settings or Discover page was pure black: Home
publishes the banner's artwork (6.5) and it never ran, so only Home → back
brought the blurred poster in. `app/backdrop-seed.ts` now seeds Home's own
banner on boot, from the cache (`cachedHero`, so a refresh paints the same
artwork Home last showed) and the weekly trending films when nothing is
cached yet. It runs only when no backdrop is published, Home is not the page
showing, and Home/Detail still publish their own over it.

The seeded artwork still did not show: `scrim.backdrop` was near-opaque
after 58 % (`AB`/`EE`/`FA`), so every page other than Home was a flat black
behind its rows and the windows opened over it had nothing to frost — the
quality and audio pickers read as a solid grey card while the Discover filter,
over bright posters, looked frosted. Lightening it to `#0A0A0C4D`/`6B`/`70`
(30–44 % black) went the other way, so the user asked for the page as dark as
it was before: the scrim is back at the reference's `#0A0A0CAB`/`EE`/`FA`
(67–98 % black). The 75 % window surface and its frost are unchanged.

**Shadow.** RN-Web 0.21 no longer carries the legacy `shadowRadius` into the
CSS blur, so the window's lift was `0 24px 0 0 black`: a hard black bar under
the card's bottom edge, obvious now that the page behind it is lighter. The web
now gets a real `boxShadow` (`0 24px 48px rgba(0,0,0,0.55)` for the float,
`0 18px 40px` for the sheet); native keeps the legacy props unchanged.

**Dim.** The dim was a child of the page, so it stopped at the navigation:
the desktop sidebar and the phone tab bar stayed bright while the page behind
the window darkened. The window now renders through a `Modal`, so the dim
covers the whole window — sidebar, tab bar and all. The floating card keeps
the content area's centre (it adds `paddingLeft = navWidth`), and the filter
sheet stops above the tab bar instead of painting over it.

The window's title (17/700), its hint and its rows share one 16 px edge; the
rows are inset pills (4 px padding + 12 px row padding) so the selected row
still reads as a pill instead of a full-bleed band. That misalignment — title
at 16, hint at 0, rows at 12 — is what made the pickers look broken.

**Titles.** `PageTitle`'s centred variant had `flex: 0`, i.e. a 0 % flex-basis,
so on the web the desktop title was a 138-wide box 0 px high: invisible at
1440 while the regression check still passed (its centre was right). It now
keeps its own width (`flexShrink: 1`) and centres itself; measured 138x48 at
(696, 12), centre 765 = the content centre.

**Focus ring.** `public/index.html` gave every `:focus-visible` element a 2 px
blue ring, and text inputs always match it (unlike a button, which only rings
on keyboard focus), so a click on the search field drew a blue box inside the
pill on top of the field's own accent border. Inputs now have no browser ring;
the field's highlight is white (#FFFFFF47), matching its white caret and
selection.

### 16.1 Verified

- Playwright, 1440x900: the Settings, Discover and Home titles are 48 px high
  and centred at 765; the quality picker is a 520x526 card at (505, 187),
  centre 765, with title, hint and rows on one edge, `backdrop-filter: blur(32px)
  saturate(1.6)`, no border and `rgba(27, 27, 33, 0.75)`; the search field
  reports a white border and no outline; the filter window is the same frosted
  card (520x704 at 505, 98) and its dim root is the full 1440x900 window, so
  the fixed sidebar at (12, 301) is dimmed too.
  390x844: the Settings picker is 342x526 at (24, 159); the filter card keeps
  its content and stops above the tab bar (762–824), which shows dimmed.
- A refresh on `/settings` and `/discover` after visiting Home paints Home's own
  banner artwork: both reported
  `https://image.tmdb.org/t/p/w300/r08LxMJCbf1SIJIWeyH9aJmdqwC.jpg`, the same
  URL Home's backdrop published.
- Playwright, 1280x800: `settings-sheet-panel` reports `box-shadow: rgba(0,
  0, 0, 0.55) 0px 24px 48px 0px` (a blurred shadow, not the old `0px 24px
  0px 0px` black band) and `rgba(27, 27, 33, 0.75)` + `backdrop-filter:
  blur(32px) saturate(1.6)`; a screenshot shows no black bar under the
  window, only the soft shadow.
- The page scrim is back at 67–98 % black: Settings and Discover render dark
  behind their rows with only the artwork's bright core showing through.
- `scripts/regression-ui.mjs` 47/47, `tsc --noEmit`, `expo lint`, `prettier
  --check` and 296 jest tests pass.
---

## 17. Player (Phase 8, started)

Phase 8 is in progress. This section records what landed first and what is
deliberately still missing. Status note (2026-12-22): Phase 9 (§19) and the
§20 provider work landed on top of this section; the Phase 8 acceptance items
listed under "Not landed yet" below (real device, Safari, codec list, system
bars, Media Session/wake lock, in-stream tracks, early-batch start) remain
open as written there.

**One interface, two adapters.** `src/player/adapter.types.ts` is the
`PlayerAdapter` from 26.1 plus a typed `PlayerEmitter`; `adapter.web.tsx` drives
an HTML `<video>` (`react-native-web` appends it into a plain `View`), and
`adapter.tsx` drives `react-native-video` (Media3) with `source.headers`, the
measured buffer config (8000/45000/700/1500) and `SelectedTrackType.INDEX` for
audio. `hls-loader.web.ts` gained `levels`, `setLevelCap`, `audioTracks` and
`selectAudio` so the Quality and Audio menus have the manifest's own data; the
native loader's surface is unchanged (native HLS needs none of it).

**Session.** `pages/player/usePlayerSession.ts` resolves once per mounted
player, ranks with the 17.3 tuple (`streamable, video playable, audio playable,
quality, preferred audio, not HEVC/AV1, HLS`), prepares rank 0 at the resume
position, moves to the next ranked source at the current position on `error` and
on the first-frame (7.5 s) and rebuffer (15 s) guards, saves progress at most
every 5 s plus on pause, close, backgrounding (Android) and unmount, marks 90 %
watched once, and hands off to `target.next[0]` when `settings.autoplay` is on.
The seek guard is `tickIsStale` (1.2 s settle), the audio pick follows
`preferredAudioOrder` (title language, this title's pick, Settings, English) and
the caption line comes from the side-loaded VTT parsed by `webvtt.ts`.

**Controls.** `PlayerPage.tsx` draws everything: picture tap toggles the
controls, they hide after 4 s of playing (never while paused, buffering, locked
or while a menu is open), a top bar (Back + title), the centred transport
(skip ±10 s and play/pause as shapes), the seek bar (`SeekBar.tsx`: a local drag
preview and exactly one seek on release), the time label `1:02:15 / 2:11:40`,
and one row: Previous and Next when the season has them, speed (`1x`, a menu of
0.5x–2x), Subtitles, Audio, Quality, picture size (Fit → Crop → Stretch),
Lock, and Fullscreen on the web. A narrow landscape window drops the three
menu labels for their glyphs so the row still fits. Lock covers the picture
with a press target that ignores every other touch; a tap shows the centred
Unlock pill. On the web with a mouse a click on the picture is play/pause, a
quick second click is fullscreen, moving the mouse brings the controls back and
the keyboard maps Space/K, the arrows, M, F, C, N, P, `<`/`>` and Esc, with a
brief feedback pill (`+10 s`, `Volume 60%`, `1.5x`). With a mouse the row also
carries the volume slider (the phone keeps its own volume buttons) and the
fullscreen button. The four menus are the app's centred pop-up window (`Sheet`
float) over the picture, the same card every other window uses. Captions are
white 18 text with four offset black edge
copies and no plate (`Captions.tsx`). Waiting is a centred spinner, buffering is
the word "Buffering" under the title, and a failure is a card with the reason and
a Back pill.

**Not landed yet (next Phase 8 slices).** In-stream text tracks (side-loaded
VTT only), Media Session, the Screen Wake Lock, the desktop one-row bar and its
gear popover, iPhone's `100dvh` fullscreen fallback, Android's system-bar
hiding (the emulator still draws its clock, Wi-Fi, battery and gesture pill
over the picture), the Android codec list (`modules/swift-codecs`), Android
header verification and the `TextureView` check, and the provider matrix on real
browsers. Early-batch start (`onBatch`) is also skipped: the session waits for
the final resolve, so the first source can arrive one fan-out later than 16.4
allows.

**Decisions.**
- **D33** | **`PlayerAdapter` renders its own surface, and the page keys the
  session by target** | The adapter needs a DOM element or a native `Video` ref,
  so `PlayerSurface` hands the adapter up once mounted; Shell's player page is
  keyed by `${kind}:${id}:s${season}:e${episode}` so a new title (or an autoplay
  next) mounts a fresh session instead of resetting state inside an effect, which
  the React Compiler lint rejects.
- **D34** | **Quality steps are sources first; manifest renditions are the next
  slice** | `qualitySteps` offers `Auto` plus one step per ranked source, with
  duplicate heights numbered `· S2`; hls.js `setLevelCap` is implemented and
  tested by hand, but no cap step is shown until the in-stream track menu lands,
  so Auto never hides the higher renditions (29.5 item 11).
- **D35** | **Progress cleanup lives in the session, not the page** | Closing,
  backgrounding and unmounting all funnel through one `persist()`; the unmount
  effect is `useEffect(() => () => persist(), [persist])`, so one save happens
  however the player leaves.
- **D36** | **The player's lists are the app's centred pop-up, not a sheet** |
  `PlayerMenus` uses `Sheet`'s `float` variant, so every list is centred on the
  content area's axis with the same dim, width, spring and close as the other
  windows; the player passes no tab-bar clearance, and a list gets 80 % of the
  window minus its title.
- **D37** | **Every chained episode carries its own next and prev** | A target
  that only carried the chains itself left the player without a Next after one
  hand-off; `playerTargetFor` now links every episode in both directions, so
  Next and Previous survive any number of steps.
- **D38** | **Lock shows its Unlock on a tap** | Locking sets every control
  hidden and leaves a full-screen picture target; a tap on it shows the Unlock
  pill and only that pill restores the controls.
- **D39** | **English audio comes first** | `preferredAudioOrder` leads with
  a pick for this title, then Settings (English by default), then the title's
  original language, then English; the player treats an unset Settings language
  as English. The title's language used to lead, which is why Italian/Hindi
  CastleTV and VixSrc tracks played.
- **D40** | **Native starts adaptive and never above 1080** | `rankForPlayer`
  takes `adaptiveFirst` and `heightCeiling`; the player asks for both on
  Android and caps the selected rendition at 1080 there. It also buffers 2 s
  before the first frame (4 s after a rebuffer) and reports progress twice a
  second. The 4K direct files were decoded in software and stuttered.
- **D41** | **Every press is silent** | `src/ui/Pressable.tsx` wraps React
  Native's `Pressable` with `android_disableSound` (F55), and every screen
  imports that instead. Android used to play its system click on every control.
- **D42** | **A language label is a token** | `audioHints` splits a label on
  everything that is not a letter or digit and maps bare ISO codes, so
  CastleTV's `English` and VixSrc's `eng` both become `en`; `chooseAudio` also
  matches a track's label through `codeForName`, because a native player can
  report an HLS audio group with an empty language. The old reader needed
  punctuation on both sides of the word, so a label that was the whole text
  matched nothing: for *Spider-Man: Brand New Day* (969681) CastleTV's 1080p
  Kannada/Malayalam/Hindi tracks looked unlabelled while VixSrc's 720p master
  (audio groups `ita`, `eng`) led, and its first group is Italian.
- **D43** | **The stream's own tracks decide, not the provider's label** | A
  label is a claim: on the emulator VixSrc answered with a Tamil-only playlist
  and CastleTV's `English` row played Tamil, and the player sat on it because
  the file did name an audio track. The session now checks the tracks it was
  given and, when none matches the preference, skips once to the next ranked
  source that advertises one, then to one that says nothing about its audio at
  all: a stream known to be Tamil is worse than one that might not be. Each
  rank is tried once (`audioRejects`), so the search always ends. Verified on
  the Pixel_6: the first play skipped from the Tamil file to CastleTV's
  `en` playlist, and the Audio menu then showed `Eng` with a check.
- **D44** | **The quality cap is set before the load, not on the first frame**
  | `selectQuality` on `firstFrame` changed `selectedVideoTrack` while
  ExoPlayer was already decoding, so it rebuilt its codec: the 10:53 run logged
  four surface generations in 30 s. The adapter keeps the cap in a ref across
  `load`, the session sets it before the first `start`, and a 25 s play then
  logged none, no codec error and no underrun.
- **D45** | **A landing page is not a source** | 4KHDHub hands out file-host
  pages (`fuckingfast.net`) and a browser player (`hbplay.pages.dev`); both
  failed `Source error` in turn, and one 1080p HEVC mkv the emulator cannot
  decode followed them. `SUSPICIOUS` in `core/adapters/4khdhub.js` drops both
  hosts now, so the English HLS that was ranked below them is reached instead
  (F56; `npm run core`, `npm run core:verify` re-run).
- **D46** | **The adapter tells ExoPlayer which container it is** | VixSrc
  serves its HLS master at `https://vixsrc.to/playlist/<id>?token=…`: no
  `.m3u8` anywhere in the path. `react-native-video` infers the content type
  from the path, so it built a progressive source and every extractor refused
  the playlist (`ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED`, then the failure
  card once the list ran out). The adapter now maps the source's `type` to the
  extension the library takes (`hls → m3u8`, `dash → mpd`, `mkv`, `webm`,
  `mp4`) and leaves `http` to the library. Measured on the Pixel_6: three
  plays (*Spider-Man: Brand New Day*, The Rookie, *Whalefall*) each started on
  rank 0 with `tracks [["it","Italian"],["en","English"]]` and picked `1 en
  English`; a 40 s play logged no `ExoPlaybackException`, no underrun and no
  codec re-init. It is also why English was rare: the one provider that
  carries `it`+`en` never played, so the player fell through to CastleTV's
  single-audio dubs.
- **D47** | **Detail's Back closes Detail, not "whatever the stack finds"** |
  `DetailPage.close` ended by calling `handleBack`, which decides from the
  whole stack (lab → player menu → player → page sheet → detail), so the press
  depended on state the page could not see, and the page stayed mounted under
  the player it had just opened. It calls `closeDetail` now, and the fake
  `closing` latch still swallows a double press. Verified on the Pixel_6 with
  the hardware Back: player → Detail on one press, then Detail's back arrow →
  Home.
- **D48** | **The title's own language leads unless Settings says otherwise** |
  `preferredAudioOrder` is unchanged in shape — pick, Settings, title
  language, English — but the player stopped substituting `en` for an unset
  Settings language. An English film still leads with English, so its Italian
  dub never wins; a Korean, Turkish or Arabic title now leads with its own
  audio instead of spending the skip budget hunting an English dub that does
  not exist and settling on whatever dub was left. A Settings choice still
  overrides it, and English is still the last resort. (**D52** reverses this:
  the files that *did* carry an English track were the ones it skipped.)
- **D49** | **VidLink names its codec, and the engine keeps it** | Every file
  VidLink served was `h265`; the provider layer dropped the field, so the
  ranking saw a 2160p entry with no codec and sent it first on a device that
  may not decode HEVC. `core/providers/reference.js` and
  `src/engine/runtime.ts` now carry `codec` through, which puts an H.264
  source at the same capped height above it (D40 caps Android at 1080, so the
  two tie on size and the codec decides). Measured: three of the four
  providers that answered for *Ne Zha 2* (980477) return sources, VidLink's
  are all HEVC mp4.
- **D50** | **The seek bar owns one Animated value and two memoized nodes** |
  Every `Animated.Value.interpolate` is a node attached to the value and
  nothing detaches it. Building the fill and the thumb interpolation in the
  render body added two nodes per render — twice a second from progress ticks
  alone — and every later `setValue` notified all of them, so the player got
  slower the longer it played. They are memoized on `progress`/`width` now.
  The row is 32 px tall with a 14 px thumb that grows to 18 px while held; a
  drag writes the value directly (no React render) and commits one seek on
  release. Measured on the Pixel_6: a drag from the middle of the bar moved
  playback from `0:12` to `1:48:45` of `2:25:01` and kept playing, with no
  `ExoPlaybackException`. A drag that *starts* in the left edge inset is a
  system back gesture, which closes the player — that is the OS, not the bar.

- **D51** | **A caption is one `Text` with a text shadow** | The white line sat
  on four absolutely positioned black copies (React Native has no stroke), and
  each copy wrapped at its own width, so the edges that did not line up showed
  below the white line as extra black text — the duplicate the user reported at
  the bottom of the player. `Captions` draws one `Text` with
  `textShadowColor/Offset/Radius` now, and the native player is told
  `selectedTextTrack: DISABLED` so the side-loaded track is not also drawn by
  ExoPlayer/`<track>` under the app's own line.
- **D52** | **English leads again, and the title's language is kept as an
  accepted fallback** | `preferredAudioOrder` is pick, Settings, **English**,
  title language. D48 had put the title's language first to stop the skip walk
  hunting a dub that does not exist, but that also demoted the English track on
  every title that *has* one (CastleTV's per-language rows, VixSrc's `en`
  audio group, the multi-audio mkv files), which is most of the catalogue. Two
  pieces make it safe this time: the ranking tuple scores the *first* match in
  the order (`audioPreferenceScore`) instead of a yes/no, so an English file
  outranks an equally tall title-language file, while the skip walk is given
  the order **plus** the title's own language, so a Korean-only file is never
  abandoned for lacking English. Measured on the bundle: *Fight Club* and
  *Game of Thrones* still resolve (CastleTV 720p ×10 / 1080p ×5); the audio
  selection itself was not re-run on a device (the emulator is gone).

**New providers, measured (2026-12-08).** Nothing new could be added without
browser-grade gating, and each candidate was measured rather than assumed:
`vidsrc.to/.in/.pm/.rip/.xyz/.net` and `api.vidsrc.cc` do not answer;
`vidsrc.me/embed/movie?tmdb=550` serves an iframe with a short-lived `data-api`
token (`/vs_src.php?type=movie&id=550` → JSON `src` on
`stellarconductornexus.com`), and that `src` answers a 463-byte "Session
expired" page to a plain HTTP client even when fetched immediately with the
gate's own Referer, cookies from the embed page and a matching `po` parameter —
it is issued to a browser session, so an adapter would need a JS engine.
`DahmerMovies` lists its directories (200) but every file behind its worker and
the directory itself answers **403** (Cloudflare) with and without its own
Referer, so its `Multi Audio`/`English` rows cannot be played. CastleTV's
`channel=` parameter changes nothing: `USA` returns the same 10 unlabelled
720p files as `IndiaA` for *Fight Club* (and 4 vs 5 for *Game of Thrones*), so
a second CastleTV entry would be a duplicate, not a provider.

**Browser providers, 28 candidates measured (2026-12-08, `npm run providers:web`,
`npm run providers:streams`).** A provider can only work in the web build if
*discovery* is CORS-readable from the page origin and the *stream* host allows
the page's requests (`src/engine/capability.ts`). Both halves were measured with
`Origin: http://localhost:8081` — the earlier probes sent no Origin, which is
exactly the request that makes a CDN echo `access-control-allow-origin`, so the
old "no ACAO" verdicts were re-tested rather than trusted. Result: 28 discovery
endpoints probed, 12 do not resolve or answer 404/403, 16 answer but 12 of those
send no ACAO at all, and `fsharetv` (echoes our origin) hands back no stream URL
in its HTML. Ranked by how close each came:

1. **CastleTV** — discovery `ACAO=*`, manifest `ACAO=*`, first segment `ACAO=*`,
   own language tracks. The only browser-playable provider, before and after.
2. **VixSrc** — the *stream* half is already open: master and segment both
   `ACAO=*`, audio groups `ita,eng`. Only `vixsrc.to/api/...` and the embed page
   have no ACAO, and Cloudflare answers a challenge to every relay tried
   (allorigins 500/408, codetabs 521, corsproxy.io 403, r.jina.ai "Just a
   moment..."), so it cannot be bridged without a host.
3. **VidLink** — `enc-dec.app` is CORS-open, but `vidlink.pro` answers 428
   without `Referer: vidlink.pro`, a header a page cannot set.
4. **fsharetv** — CORS-clean page, no playable URL in it (the stream is built in
   JS); no adapter can read it without a browser engine.
5. **4KHDHub** — stream fetch aborts, the verified rows answer 403.
6. **DahmerMovies** — directories list, every file answers 403 (Cloudflare).
7. **StreamFlix / OneTouchTV** — `fetch failed` / image playlists.
8. **VidFast, VidNest, VidRock, Vidora, 2embed, embed.su, multiembed, 111movies,
   peachify, vidplus, vidsrc.* (xyz/icu/pro/stream/in/net/me)** — no ACAO on the
   page that holds the result, or DNS/404; nothing a browser could read.

So the list of *working* browser providers cannot be filled to eight from the
public embed APIs. The honest deliverable is the one CORS-open backend widened
(D53) plus this measurement, and it is in the repo so a re-check is one command.

- **D53** | **Every CastleTV language track is offered, and 4K is asked for** |
  `pickPreferredTracks` kept only tracks with `existIndividualVideo === true`
  whenever one had it, so a title whose English row is marked `false` never had
  English requested at all — *Deadpool & Wolverine* lists `English (en,
  individual=false)` next to Hindi/Tamil/Telugu, and *Fight Club* lost Tamil the
  same way. All tracks are returned now, individual-video ones first so a later
  failure cannot starve them; `RESOLUTIONS` is `[4, 3, 2, 1]` (4 was never
  asked for, so 1080p/4K renditions stayed hidden behind `[3, 2, 1]`).
  Measured after the change: *Fight Club* 10 → 12 sources with Tamil included,
  *Deadpool & Wolverine* resolves its English track, and CastleTV remains the
  browser's only `BROWSER-OK` provider. Not re-run on a device.

**Providers, measured again (2026-12-07, `npm run matrix:node`).** Of the 24
providers in the bundle, seven returned sources for the three probe titles:
`ref-castletv`, `ref-vixsrc`, `ref-4khdhub`, `ref-dahmermovies`, `ref-vidlink`,
`ref-streamflix`, `ref-onetouchtv`. All 17 CinePro providers returned zero, so
the enabled set the app already uses is the whole working set: adding providers
now means writing new adapters, not unblocking old ones. On the web the wall is
CORS: `vixsrc.to/api/...` answers 200 with **no** `access-control-allow-origin`,
and VidLink's API does the same, so a browser cannot call either; CastleTV
remains the only provider a browser can both discover and play.

**On the device (Pixel_6, Android 14 / API 34, x86_64, 1080x2400 at 420 dpi,
debug build over Metro).** The first run found a native-only bug: the adapter's
`load()` started `paused`, so a source showed its duration with a black picture
and a Play button. Starting a loaded source playing fixed it; after that The
Rookie `Pilot` played to `43:16` and `Crash Course` to `1:03 / 43:16`, and a
movie to `2:25:01`.

- **Landscape:** entering the player turns the window to 2400x1080 and leaving
  restores portrait; the orientation lock only runs on native.
- **Lock:** locking hides the top bar, transport, seek and every control and
  leaves the picture and its captions alone; a tap shows the centred Unlock pill
  and Unlock restores the controls (`phase8-android-lock.png`).
- **Picture size:** the button's label moved Fit → Crop and the picture filled
  the 2400-wide window instead of the letterbox
  (`phase8-android-aspect-crop.png`; Fit is `phase8-android-player-fit.png`).
- **Menus:** the speed window is a centred card at `[636,119]–[2001,962]` on
  2400x1080; its centre 1318 is the content area's centre (236–2400), and its
  title and rows match the other windows. Six 50 dp rows do not all fit in a
  411 dp-high landscape window, so the list scrolls.
- **Next:** the Next button on `Pilot` opened `Crash Course` and moved the
  title; the hand-off target then had no Next of its own, which is why the chain
  now covers every episode (D37). Previous after a hand-off is unit-tested; it was
  not re-run on the device after that fix.
- **Not on the phone, by design:** the volume slider (mouse only), fullscreen
  (web only) and the keyboard. The system bars are **not** hidden: the clock,
  Wi-Fi, battery and gesture pill sit over the picture.
- **Media:** the emulator's HEVC decoder logged `c2.goldfish.hevc` errors and one
  source stayed on "Buffering" for about 40 s before its first frame; The
  Rookie's H.264 sources started in seconds. A physical phone, the codec list
  (17.6) and header-gated sources are still untested.

**Verified.** `tsc --noEmit`, `expo lint` and Prettier pass; `__tests__/
player.test.ts` covers the time label, the clamps, the end guard, the seek
guard, 90 % watched, the speed steps, the English-first audio order, the
ranking tuple (English audio, adaptive first, height ceiling), the audio and
caption rows, the quality steps and the WebVTT parser, and `detail.test.ts`
covers the two-way episode chains. The core was rebuilt (`npm run core`,
`npm run core:verify`): CastleTV, VixSrc, 4KHDHub and DahmerMovies now hand
their audio language tracks to the engine, so an English source can outrank a
Hindi/Italian sibling. The UI regression harness still passes 47/47. On the
emulator a rebuilt debug app opened and The Rookie played after the change; the
foreground was taken by Expo Go during the Audio-menu check, so the selected
track and frame smoothness were not captured there. The silent-press change is
verified by the shared wrapper and the passing UI harness, not by listening. Playwright against the
static build opens `/watch/tv/1399/1/1`: the player covers the whole 1280x800
window, the row has speed, picture size, lock, fullscreen, volume and mute, `>`
moves the speed to 1.25x with a feedback pill, `ArrowRight` shows `+10 s`, the
Quality window is a 520-wide centred card (`x` 425–945, its centre on the
content axis), Esc closes it, Lock hides the controls, a tap shows Unlock and
Unlock restores them, and picture size cycles Fit → Crop with no page errors.
No stream could be started there (the providers refuse cross-origin fetches), so
playback, resume and the failure path were not seen in a browser. The UI
regression harness passes 47/47 against the rebuilt `dist`.

## 18. Reliability and performance pass (2026-12-10)

A read-through of every subsystem, fixing root causes without adding features or
infrastructure. Each item below was verified in code and, where the bug was in a
pure function, pinned by a test.

**Engine.** `allowedProviderIds` now reads the browser gate directly:
`isAdapterWebPlayable` (`src/player/web-adapters.generated.ts`, D24) decides the
web list, while Android keeps accepting `ok | partial` (§16.2). Before this, a
`partial` provider whose discovery is CORS-blocked on the web spent a timeout
before the player admitted it had nothing. The core's process-wide header
registry was cleared at the start of *every* resolve, so a second title could
wipe the first one's entries in the microtask between recording headers and
normalising them; an `activeResolves` counter now clears only when no resolve
holds the registry and again when the last one leaves. Disk-cache pruning no
longer runs one entry over its limit (`>=` → `>`).

**Player.** Finishing a play now deletes its Continue Watching entry immediately
(`removeProgress`) instead of leaving it at 100 % until the next app start, and
`persist()` refuses to write a finished play back; an explicit replay or seek
clears the flag. `PlayerPage` passes a stable `onAutoplayNext`, so the session's
adapter subscription is not re-created on every controls render. The web adapter
calls `video.play()` from `load` (matching native) and reports a refused autoplay
as paused, tracks and clears the resume-seek listener on load/destroy, skips the
250 ms poll while the element is paused (pause/seek report explicitly), and
reports `pause` so media keys reach the UI.

**Data and storage.** TMDb disk pruning reads `at` from the head/tail of each
stored body instead of JSON-parsing all of them, and a failed cache write is
best-effort: a full disk no longer turns a body the network just returned into a
failed request. `EnvelopeStore.flush` and `ParentalCache.flush` record `saved`
only after `kv.set` returns, so a throwing write keeps the difference for the
next flush. `loadShelf` keeps one pool slot per market even when a market fails,
so the leading-market bonus is not silently reassigned and the cached first
paint and the network answer rank identically.

**Verification.** `npm test -- --ci` 29 suites / 342 tests; `npx tsc --noEmit`,
`npx expo lint` and `npm run format:check` clean; `npm run core:verify` (CinePro
`98ba005`, 24 providers, 229 KiB); `npm run check:bundles` 5/5 with the web
export at 29 files / 7.9 MiB and Android at 27 files / 8.8 MiB (unchanged).
New coverage: `capability.test.ts` (web gate), `runtime.test.ts` (gated provider
selection), `stores.test.ts` (`removeProgress`), `tmdb.test.ts` (failed cache
write), `home.test.ts` (a failed leading market keeps its slot). `onBatch` still
does not feed the player: the session keeps waiting for the final resolve (§17).

## 19. Phase 9 — installation and PWA (2026-12-10)

Implemented to §27 without adding a dependency or a backend. The old
`src/app/install.ts`/`install.web.ts` pair (a `beforeinstallprompt` listener that
returned `null` on native) is gone; `src/install/` now owns detection, the APK
lookup, the hook and the dialogs, and `HomePage` renders `InstallButton` plus one
`InstallDialog`.

**Detection (`install/detect.ts`).** Pure and unit-tested: browser before OS (the
Chromium token beats Safari's), iPadOS recognised by `/Macintosh/` with
`maxTouchPoints > 1` (a touchless Mac stays `mac`), and `standalone` from
`matchMedia('(display-mode: standalone)')` or iOS's `navigator.standalone`.
`installKindFor` maps iOS → `ios-instructions`, Android browsers → `android-apk`,
Chromium desktop → `pwa-prompt` only when the event was captured (otherwise
`manual-instructions`), and everything installed or native → `none`.

**APK flow (`install/apkDownload.ts`).** `latest()` calls GitHub's
`releases/latest` for `GITHUB_REPO` (now `OznayLeaf/Swift-Rewrite`), caches the
answer in memory/sessionStorage for 10 minutes (shared with Phase 10's updater),
picks universal → arm64 → largest `.apk` (a source archive never wins), and maps
403 to `rate_limited`, 404 to `no_release`, an empty APK set to `no_apk_asset`,
offline transport to `offline`, everything else to `unknown`. The download is a
programmatic `<a download>` click, so the page never navigates; a blocked click
reports `download_blocked`.

**Hook (`install/useInstall.web.ts`).** Reads the platform once, keeps the
browser's single-use prompt (captured by `public/install-capture.js`, external so
the CSP stays `script-src 'self'`), also listens itself in case it mounted before
the early script ran, uses `appinstalled` and an optional
`getInstalledRelatedApps()` probe, and resets `started` to `available` after the
8 s toast. The native `useInstall.ts` returns `kind: 'none'`, `state:
'installed'`, so no UI renders on Android.

**UI.** `InstallButton` is the 46 round icon left of Search with a spinner while
resolving/downloading and a 1.2 s check on success; it hides when `kind ===
'none'` or installed. `InstallDialog` is a compact bottom sheet / centred 420
dialog: `IosInstructions` (drawn toolbar, Share ring, Add row and Add pill, iPad
toolbar at the top-right, iOS-Chrome caption "in the toolbar"), a manual-steps
body, and an error body with Retry and the same asset's Download link.
`useInstall.web.ts` exposes `browser`/`iosVariant` so the copy can name the right
control.

**Offline.** `install/offline.ts` is a `useSyncExternalStore` around
`navigator.onLine`; Home shows a one-line "You're offline" note, and the player's
empty resolve now says "You're offline. Connect to play this title." instead of
blaming the provider. `registerServiceWorker.web.ts` registers only in a
production build over HTTPS/`localhost`, after `load`; the native file is a
no-op.

**Service worker.** `public/sw.js` is hand-written: `install` precaches the
injected list, `activate` deletes old `swift-*` caches and claims clients,
navigations are network-first with a 3 s budget falling back to the cached
`index.html` then `offline.html`, same-origin static files are cache-first, and
`image.tmdb.org` is stale-while-revalidate in a 300-entry cache (opaque allowed).
Range requests, `video`/`audio` destinations, `.m3u8/.ts/.m4s/.mp4/.vtt` and every
cross-origin non-image request pass through untouched. Cache writes are wrapped:
a `QuotaExceededError` no longer turns a good network answer into a failure.
Updates wait for a `SKIP_WAITING` message (the Phase 10 toast will send it).
`scripts/make-sw.mjs` hashes the shell, lists `index.html`, `offline.html`,
`install-capture.js`, the manifest, icons and hashed JS/CSS/fonts, replaces the
`__SW_BUILD__`/empty-list placeholders, and exits 1 on a missing export or file.

**Hosting files.** `public/_redirects` (`/* /index.html 200`) and
`public/_headers` (SPA CSP with `script-src 'self' 'wasm-unsafe-eval'`,
`frame-ancestors 'none'`, no-referrer, immutable hashed assets, `no-cache` for
`sw.js`/`index.html`/the manifest) are in place now because the worker's
freshness depends on them; Phase 11 only wires the Pages project. Prettier
ignores the two extensionless files.

**Verification.** `npm test -- --ci` 30 suites / 361 tests (new
`install.test.ts`: UA fixtures, install-kind mapping, release/asset selection,
cache and error mapping); `npx tsc --noEmit`, `npx expo lint` and
`npm run format:check` clean. `npm run export:web` emits `dist/web` with a
build hash in `sw.js` and 30 precache entries, all present.
`npm run check:bundles` re-runs both exports and stays green with the new
`public/` files (web 34 files / 7.9 MiB, Android 32 files / 8.9 MiB). Real-device
acceptance (§27.8) still needs an iPhone/iPad, an Android browser and Windows
Edge/Chrome, and the APK branch needs a published GitHub release; both are
outside this environment.

---

## 20. CinePro expansion: 24 sources investigated (2026-12-16–22)

> Renumbered from a duplicate "§18" (the first §18 is the 2026-12-10
> reliability pass). This work is **uncommitted** on top of HEAD `f298b86`
> (2026-12-14): new adapters live in `core/adapters/` and `scripts/cinepro-live.mjs`
> / `scripts/probe-adapters.mjs` are untracked. `CINEPRO_INTEGRATION_REPORT.md`
> is the 2026-12-16/17 snapshot of the first half of this section and is
> superseded where D67–D70 below differ from it: the media proxy it
> describes (§4, `worker/`) was removed in D67, TwoEmbed/Videm are no longer
> offered on web, VidGold (D68) and LookMovie (D70) landed after it, and the
> counts moved (28 → 30 providers; 432 → 434 tests).

Full evidence in `CINEPRO_INTEGRATION_REPORT.md` (snapshot, see note above). As measured
2026-12-16/17, three additional sources played on web: **VidRock** directly (new plain-id +
AES-GCM contract, `ref-vidrock`, played unseeded in Chromium 2/3 probe titles), and
**TwoEmbed**/**Videm** through the scoped media proxy below (played in
Chromium through Swift's own player harness) — the proxy route was removed in D67,
so TwoEmbed/Videm are Android/Node-only in the current tree and the web gate is
`ref-castletv` + `ref-vidrock`. PrimeSrc + eleven file-host
extractors landed as adapters/library code; PrimeSrc's link endpoint is
Turnstile-gated, so it resolves no live sources from fetch clients.

- **D54** | **A single-purpose, allowlisted media proxy for the buzz routes; opt-in and web-only (superseded by D67; kept as the record of why it existed)** |
  §16.2 option E is superseded for exactly two endpoint families (buzz
  discovery/playlists and VidRock's Referer-locked CDNs) because browsers
  cannot set the headers they demand and they send no CORS headers — a
  measured hard wall, not a preference. `worker/` is one fetch handler with
  an exact-host allowlist (buzz hosts, planetaryodyssey/*.ngcloud.app,
  *.1x2.space segment CDN), manual redirect re-validation, fixed upstream
  UA/Referer, GET-only, and PNG-polyglot TS unwrapping. It is used only
  when `EXPO_PUBLIC_SWIFT_PROXY_URL` is set at web-export time; Android
  never uses it, and direct playback is always preferred where it works.
  The same handler served from Node proved TwoEmbed/Videm/VidRock playback
  in Chromium (`scripts/playback-proxy.mjs`, `core/out/proxy-playback.json`).

- **D55** | **The validator falls through empty first segments** | One buzz
  rendition serves a header-only (67-byte PNG) first segment at the origin
  while its second segment is full media (measured). `validateHls` now
  probes up to three segments when the probed segment is *empty* only;
  HTTP/HTML/JSON answers still fail immediately. Covered by
  `__tests__/validator.test.ts`.

- **D56** | **Buzz media needs a desktop UA, declared as a source header** |
  `/_stream` answers 403 `{"error":"unavailable"}` to missing/mobile UAs
  and 200 to a desktop Chrome UA (measured). The buzz adapters declare
  that UA in `headers`, which the existing §16.5 hand-off already carries
  to ExoPlayer/hls.js; the embed page additionally refuses referer-less
  requests, so the adapter sends one and `http.web` now honours an
  explicit `referrerPolicy` instead of forcing `no-referrer`.

- **D57** | **Web English/720p fix: judge image playlists by bytes, and filter muxed TS audio PIDs in the hls.js loader** |
  User report (2026-12-17): Spider-Man: Brand New Day and The Odyssey played
  at 480p with no English on web while Android was fine. Two measured root
  causes, both web-only: (1) hscow/castletv segments are TS bytes named
  `.jpg`, and the validator rejected every such playlist by extension before
  reading a byte — web fell through to 480p. `sniffKind` now detects image
  magic (JPEG/PNG/GIF/WebP) and the verdict is by segment content; TS-in-.jpg
  validates. (2) Those TS files mux up to six AAC tracks (PMT descriptors
  hin…eng, English last); Media3 selects the PID natively, hls.js cannot.
  `src/player/ts-filter.ts` parses PAT→PMT and drops every audio PID but the
  preferred one in a wrapping fragment loader (`hls-loader.web.ts`), fed by
  `PlayerAdapter.setAudioLanguagePreference` from the session's existing
  preference order. Verified on real segment bytes (only video+eng survive)
  and in Chromium (both titles now play 720p direct; eng rendition selectable
  on the VixSrc master via proxy). The loader wrapper must delegate
  `stats` — hls.js' FragmentLoader writes `loader.stats.retry` (measured
  internalException without it).

- **D58** | **Proxy egress: Cloudflare Workers IPs are soft-blocked upstream** |
  A temporary `wrangler deploy` smoke test (2026-12-17) proved the worker
  bundles and serves, but buzz answers 403, VixSrc discovery fails, and the
  planetary CDN returns 72-byte placeholder segments from Workers egress —
  the same handler on a residential connection resolves and plays all three.
  `scripts/proxy-server.mjs` is therefore the documented deployment for the
  buzz/VixSrc/1080p routes; a Cloudflare deployment alone is not sufficient.
  Direct CastleTV/VidRock playback (with D57) needs no proxy at all.

- **D59** | **Two bring-up bugs found by testing the real app, not the harness** |
  (1) The TS filter matched loader contexts `frag`/`audio`, but hls.js 1.7.4
  passes `media-fragment`/`audioTrack` — the filter never engaged in the app
  (harness playback still worked, unfiltered, which hid it). Reproduced via
  the real UI on the dev server and fixed to the real enum values; the
  `[ts-filter]` logs (gated on `localStorage['swift-ts-debug']`) now show
  `chosen= en 262` on both desktop and Android-Chrome-on-LAN.
  (2) On insecure origins (phone browser at `http://192.168.x.x:8081`) there
  is no `crypto.subtle`, so `installSubtleLite` took the lite path and its
  plain `host.crypto = …` assignment threw (getter-only `window.crypto`),
  killing the bundle at load — "no sources found" for everything on the
  phone. Installation is now try-assignment → `defineProperty` → expando →
  module-level fallback in `getSubtle()`, and never throws. Covered by
  `__tests__/crypto-shims.test.ts`.

- **D60** | **Muxed-TS languages are verified from the PMT and shown in the Audio menu** |
  Most web sources showed audio `Unknown` (and an empty menu) because the
  only language claims available were provider labels for one shared file,
  which runtime dedupe correctly refused to trust. The file itself declares
  its tracks: the validator now parses PAT→PMT (`src/engine/ts-parse.ts`,
  shared with the D57 filter) from the probed segment and stamps
  `audioVerified` + the PMT language list onto the source. The Audio menu
  renders those as `ts:<code>` rows for the current source; picking one
  promotes it in the session preference and reloads the source so the TS
  filter keeps that PID (native players select the PID themselves).
  Verified in the real app: menu shows Hin/Tam/Tel/Kan/Mal/Eng (was
  `Unknown`), default playback filters to eng, picking Hin reloads and
  filters to hi@257 with playback continuing at position.

- **D61** | **The TS filter must also rewrite the PMT, or hls.js plays silence** |
  Dropping unwanted audio PIDs is not enough: with the original PMT still
  declaring them, hls.js' transmuxer waits on the first declared audio track
  (Hindi) that never arrives — decoded audio bytes stay 0 while video plays
  (measured: Spider-Man/Odyssey/Home Alone silent, Dune 2 unaffected because
  its first/only kept track aligns). The filter now rebuilds the PMT section
  with only the kept entries (MPEG CRC-32 recomputed) and swaps it into the
  first PMT packet of every segment. After the rewrite every tested title
  decodes audio with the filter on (Chromium `webkitAudioDecodedByteCount`
  > 0 across castletv/vidrock × 4 titles, filter on/off).

- **D62** | **Proxy URL must be read from `process.env` first; tablet is the reference deployment** |
  `Constants.expoConfig.extra` is empty in the web dev runtime, so the
  proxy URL was never picked up locally even with
  `EXPO_PUBLIC_SWIFT_PROXY_URL` set (env var proven present in the bundle).
  `readProxyUrl` now tries the inlined `process.env.EXPO_PUBLIC_*` value
  first, `extra` as fallback. Reference deployment measured working:
  spare Android tablet (Termux, Node, `scripts/proxy-server.mjs`) on the
  home LAN — health, VixSrc discovery (eng/ita) and buzz resolution all
  answer from the tablet, and the web app resolves through it. Permanent
  form: DHCP reservation + Termux:Boot auto-start + Tailscale Funnel HTTPS
  (free, no card); Cloudflare-hosted egress stays soft-blocked (D58).

- **D63** | **1080p surface fixes: verify Auto masters first, bound VidRock subs, let LAN http proxies be web-playable** |
  With the tablet proxy wired, no 1080p source appeared on web. Three
  measured causes: (1) `computeWebPlayable` rejected every non-https URL, so
  all proxy-wrapped sources (http LAN by necessity) were filtered before
  ranking — loopback/RFC1918 http is now allowed (public http still not).
  (2) Auto-labelled masters (planetary 2160/1080) sat behind labelled 720p
  sources in the 6-check web verify budget and the 5 s deadline expired
  before they were fetched; up to two Auto masters are now checked first.
  (3) VidRock awaited its subtitle fetch sequentially before returning any
  sources, so one slow subs request blew the 6 s provider timeout and
  discarded everything; subs now run parallel and time-boxed at 2 s.
  Fan-out concurrency also rose 12 → 20 so slow proxy-backed providers
  (buzz races ~11 s) cannot starve later providers out of the global
  budget. Verified in the real app via LAN origin: planetary master
  verifies 2160p, ranks first, and plays (3840-wide rendition) through the
  tablet proxy, with English audio.

- **D64** | **Web proxy discovery via DuckDNS TXT when the upstream router is unreachable** |
  The home network is double-NAT (`192.168.110.x` behind a router whose WAN
  is `192.168.1.3` from `192.168.1.1`); the upstream device's admin is
  HTTPS-only with an unknown password, so the D62/DuckDNS+Caddy port-forward
  path cannot be completed there (its LAN side is fully verified: cert via
  DNS-01 under proot, health 200 over the LAN). Tailscale Funnel is not a
  fallback on the tablet (Termux `tailscaled` crashes; the Android app has
  no Funnel CLI). Instead the tablet supervisor `scripts/tunnel-daemon.sh`
  keeps a Cloudflare quick tunnel up and publishes its current hostname to
  the `swiftproxy.duckdns.org` TXT record; a portless DuckDNS
  `EXPO_PUBLIC_SWIFT_PROXY_URL` is resolved by `src/engine/proxy-discovery.ts`
  via DNS-over-HTTPS at playback time (explicit-port and all other origins
  pass through untouched, Android unaffected). Verified 2026-12-21 in
  Chromium: with only the DuckDNS name configured, the app discovered the
  fresh `*.trycloudflare.com` tunnel, resolved buzz/VixSrc/Videm/TwoEmbed
  through it, and played Spider-Man with working audio-track switching.
  Tablet reboot verified the same day: the Termux:Boot script auto-started
  the proxy and supervisor, a fresh tunnel was published to TXT at 13:32,
  and playback through discovery was unchanged.

- **D65** | **A single WEBP placeholder segment must not condemn a planetary master** |
  User report: no 1080p servers for Dune 2 / Spider-Man / Home Alone.
  Measured: VidRock's planetary masters declare 2160/1080/720/360
  (Spider-Man) and 1080/720/360 (Dune 2, Home Alone), but the CDN
  interleaves 72-byte WEBP placeholder segments among TS segments —
  segment 0 is WEBP on all three titles while segment 1 is TS. The
  validator returned `image playlist` on the first image segment and the
  whole master was definitively rejected, so no 1080p+ source survived
  (intermittently masked when a run happened to probe a TS segment
  first). The segment probe now continues past image/empty segments
  (up to 3 probed) and only rejects when every probed segment is an
  image; master-declared heights also survive inconclusive child probes
  (they are host evidence, unlike provider labels), batch deadlines are
  per-item so one slow master cannot discard answered siblings, and the
  verify budget gains +4 s when Auto masters are queued. Re-probed in
  the real app: Spider-Man verifies 2160p✓, Dune 2 and Home Alone
  1080p✓, rejected=0, Quality menus show the top tier. Full suite
  454/454.

- **D66** | **A manual 1080p pick must not be timed out, ABR'd, or errored away** |
  User report: clicking 1080p loaded ~5 s then fell back to 720p.
  Measured chain through the tablet tunnel: (1) the 7.5 s first-frame
  guard expired during the master→child→segment fetch chain (~1 s per
  tunnel hop) and the session advanced to a direct 720p source —
  proxy-wrapped sources now get 25 s; (2) Quality-menu source steps
  loaded the master in Auto, and the ABR estimator (poisoned by
  tunnel-latency fragment times) settled on 720p — a source pick now
  also applies its verified tallest height as a cap, and `setLevelCap`
  remembers the cap until MANIFEST_PARSED (applying it at attach time
  used to compute best=-1 on empty levels and drop the pick), selects
  the highest rendition ≤ cap regardless of level order, and forces it
  via `currentLevel`+`nextLevel` (manual level readback verified);
  (3) planetary's interleaved 72-byte WEBP placeholder segments (D65)
  errored fragments into level down-switches — the fragment loader now
  substitutes TS null packets for tiny image-magic fragments so the
  demuxer skips them cleanly. Re-probed in Chromium: clicking 2160p
  plays the 3832-wide rendition on the same source (frame ~6–13 s,
  position kept) with no source fallback; at 2160p's ~15 Mbps the
  tunnel eventually stalls and the normal stall guard advances —
  bandwidth reality, not the pick being discarded. 454/454 tests,
  typecheck/lint clean.

- **D67** | **Remove the media proxy entirely (supersedes D54/D62/D64/D66-proxy)** |
  User decision 2026-12-21: 720p direct looks great, but 1080p through
  the tablet tunnel takes forever and blockifies under motion — the
  proxy's cost (tunnel latency + tablet transcoding-by-copy) outweighs
  its coverage gains. Removed every line of the CinePro media-proxy
  feature: `worker/` (handler + wrangler deps), `scripts/proxy-server.mjs`,
  `scripts/tunnel-daemon.sh`, `scripts/playback-proxy.mjs`,
  `src/engine/proxy-discovery.ts`, the `EXPO_PUBLIC_SWIFT_PROXY_URL` /
  `extra.swiftProxyUrl` / `PROXY_URL` config plumbing (`src/config.ts`,
  `app.config.ts`), `PROXY_WEB_ADAPTERS` + lazy proxy gate in
  `capability.ts`, runtime proxy injection + proxy timeout,
  `FIRST_FRAME_PROXY_MS`, proxy branches in `vixsrc.js` / `lib/buzz.js` /
  `vidrock.js` / `core/providers/reference.js`, the dead `/v1/proxy`
  unwrap in `normalize.ts`, harness `proxyUrl` plumbing, proxy tests
  (`proxy`, `proxy-discovery`, proxy cases in buzz/vidrock/capability),
  `docs/tablet-proxy.md`, and local `.env.local`. Bundle rebuilt:
  `buzz/sources` / `vixsrc/sources` / `proxyUrl` occur 0 times in
  `core/adapters` + `src`. What remains named "proxy" is only the
  CinePro *framework* shim (`createProxyUrl` in
  `core/shims/omss-framework.ts`, tested by `shim-proxy.test.ts`), which
  proxies nothing — it returns URLs untouched and records headers — and
  vendored CinePro providers that call it. Consequences, measured before
  removal: TwoEmbed/Videm/VixSrc-direct and VidRock's Referer-locked
  servers no longer resolve on web (CORS/Referer gates restored; the
  generated web gate already listed only castletv+vidrock), Android is
  unchanged (it always ran direct), and the tablet services are no
  longer needed by Swift at all. Historical D54–D66 entries stay as the
  record of why the proxy existed and how it behaved.

- **D68** | **VidGold joins as a reference adapter (Android-direct, web-gated)** |
  Deep search 2026-12-21 for a replacement source (LookMovie=p-stream
  token flow, CineSrc=encrypted RSA bootstrap, VidFast=CF 403 headless,
  CNO=master 404 without a client-token gate we will not impersonate,
  StreamIMDb=dead VaPlayer API, MovySX=seed+cipher shards — all rejected
  with evidence). VidGold's lane JSON API (`g.vidgold.vip`, lanes
  s1/s4/s2/s3/s5/s7/s6) is the simple survivor: measured live, the
  Sovereign lane returns an ngcloud HLS source (TS segment verified) for
  Dune: Part Two and Home Alone plus merged subtitle sets; all lanes
  null for Spider-Man: Brand New Day (not in their catalog yet — the
  adapter returns [] rather than inventing sources). `core/adapters/
  vidgold.js` fans out over lanes in parallel, emits quality rows (or
  the lane master bucketed by declared height), carries player
  Origin/Referer/Sec-Ch-Ua headers, dedupes subtitles by language, and
  implements no dubbed-audio phase and no invented audio languages in
  v1. Allowlist: android partial (sources verified in Node, no emulator
  first-frame yet), web blocked (CDNs CORS-allow only the player
  origin), node ok. Bundle: 29 providers (17 CinePro + 12 reference),
  `core:verify` passes; full suite 429/429, typecheck/lint clean.

- **D69** | **Player menus must render inside web fullscreen, not through the Modal portal** |
  User report: in fullscreen the button windows never appeared (they sat
  under the video). Measured in Chromium: fullscreen itself was correct
  (requested on the player root, controls visible), but `Sheet` renders
  through an RN `Modal`, which portals outside the fullscreen element —
  the panel existed at full size/opacity with `insideFullscreen: false`
  and the video's picture layer on top at its centre. `Sheet` now tracks
  `document.fullscreenElement` (seeded synchronously at mount, so the
  inline branch is taken from the first frame and the open spring is not
  stranded at opacity ~0 by a remount) and renders the float window
  inline — no Modal — while fullscreen is active; exit falls back to the
  Modal path automatically via `fullscreenchange`. Verified by
  screenshot + DOM probe: Quality panel inside fullscreen, opacity 1,
  options hit-testable; non-fullscreen Audio menu regression-checked
  (Hin pick still switches and keeps playing). Player tests 40/40,
  typecheck/lint clean.

- **D70** | **LookMovie joins as a reference adapter (second new provider)** |
  Follow-up deep search (2026-12-22) for one more direct source beyond
  VidGold. Candidates measured and rejected with evidence: FshareTV
  (search returns unrelated items for Dune/Spider-Man, watch page 403
  direct), Catflix+TurboVid (both domains DNS-dead), CineSrc (encrypted
  RSA bootstrap handshake), VidFast (Cloudflare 403 to headless
  Chrome), CNO (master 404 "Not on this server" without a client-token
  gate we will not impersonate), CinemaOS (disabled upstream, embed
  descriptors only). LookMovie's lmscript.xyz JSON API is the survivor:
  `/v1/movies?filters[q]=` → match on normalized title + year (refuses
  to guess between same-title candidates of different years) →
  `/v1/movies/view?expand=streams,subtitles` (TV via `/v1/shows` +
  episodes + `/v1/episodes/view`). Measured live: exact matches with
  TS segments and deduped subtitles on Dune: Part Two, Spider-Man:
  Brand New Day, Home Alone and Breaking Bad S1E1 (3 quality streams
  each). Search/view send no CORS headers so the web gate excludes it;
  the playlist CDN answers ACAO * and play URLs are IP-bound to the
  fetching device, suiting direct Android playback. Allowlist: android
  partial, web blocked, node ok. Bundle: 30 providers (17 CinePro + 13
  reference), `core:verify` passes; full suite 434/434, typecheck/lint
  clean.

---

## 21. Phase 10 — updates (2026-12-23)

Implemented to §20. Decision numbers continue the §20 sequence.

- **D71** | **Local release signing; EAS Update on the personal Expo account** |
  The APK is built locally with Gradle and signed with a dedicated keystore
  generated for this project (`swift-release.jks` at the repo root, passwords
  in gitignored `signing.properties`; `plugins/withAndroidSigning.js` copies
  them into the generated `gradle.properties` and points the release build
  type at them, falling back to debug signing when absent). Certificate
  SHA-256 `cbbab0d0…e265a2`. **Back this keystore up off-machine: losing it
  means no future APK can install over a published build.** EAS project
  `cc570c64-87a9-4f80-bbba-c5af613ac9ce` (account `user654321`) created with
  `eas init` + `eas update:configure`; the CLI cannot write a dynamic TS
  config, so `extra.eas.projectId`, `runtimeVersion: fingerprint` and the
  `updates` block (incl. the channel header) were set in `app.config.ts` by
  hand and then confirmed with `eas update:configure` and `expo config`.
- **D72** | **Channel for local builds rides `SWIFT_UPDATE_CHANNEL`** |
  EAS profiles set the channel for cloud builds; a locally built APK gets
  `updates.requestHeaders: {"expo-channel-name": …}` from
  `SWIFT_UPDATE_CHANNEL` at prebuild time (default `production`). Measured:
  the evaluated channel changes the fingerprint hash (production config →
  Android runtime `99803a1b…`; `SWIFT_UPDATE_CHANNEL=preview` prebuild +
  publish → `29e5386f…`), so the publish environment must match the build
  environment for a test build. The shipped `v1.0.0` APK embeds fingerprint
  `99803a1b3575170c8b787ea60335a4f9063e33e1` (verified from
  `assets/fingerprint` inside the APK) and the production channel.
- **D73** | **One store, three paths** | `src/updates/store.ts` holds OTA,
  APK and service-worker phases for the Settings row and the Shell banner.
  Native OTA (`ota.ts`, `expo-updates` guarded by `isEnabled` + `!__DEV__`),
  GitHub APK (`apk.ts`: shared `latest()` lookup, semver compare with a
  `versionCode:` body-footer fallback, resumable legacy-FS download,
  content-URI installer intent, unknown-sources settings fallback), web SW
  (`swUpdate.web.ts`: waiting-worker banner, `SKIP_WAITING`, hourly
  `registration.update()`, reload deferred while the player is open so
  playback is never interrupted). Checks: launch + foreground, throttled
  6 h (20.3). `expo-file-system/legacy` is used deliberately — SDK 58 still
  exports `createDownloadResumable`/`getContentUriAsync` there.
- **D74** | **v1.0.0 is a full release, arm64-v8a only** | `app-release.apk`
  built `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a`: 30 MB,
  `versionCode 1` / `versionName 1.0.0`, `native-code: 'arm64-v8a'`,
  `apksigner` v2 verified against the D71 key, APK SHA-256
  `F565712C…EDEA`. Published as GitHub Release `v1.0.0` (not a prerelease —
  `releases/latest` ignores prereleases) with
  `swift-v1.0.0-arm64-v8a.apk`, which `pickApk` prefers; unauthenticated
  `releases/latest` verified to return it.

**OTA reception, measured (2026-12-23).** A preview-channel x86_64 test APK
(same signing key, same `99803a1b…` fingerprint, preview channel header) was
built and installed on the Pixel_6 emulator (existing debug-signed install
rejected — signature mismatch is the update-integrity check working). A
preview update carrying a visible marker footer text was published
(update ID `01a2a344-…`, runtime `99803a1b…`), then: launch → download on
load → force-stop → relaunch → Settings footer read
`Swift · personal build · OTA-TEST-99803A` via uiautomator dump. Marker
reverted afterwards; the preview channel holds the marker update until the
next preview publish. Not yet done: a **production** OTA publish (no
JS-only change pending — first real one ships `eas update --channel
production`), an arm64-device install/update run, and the in-app APK
updater's on-device install (code-complete; needs an installed older build
plus a newer release to exercise end to end).

**Windows build hygiene (measured, this machine).** Local release builds hit
`ENOTEMPTY`/access-denied on freshly created files and empty directories
across `node_modules/*/android/build` and `android/` (a stale Metro dev
server held `android/`; Defender scanning locks fresh `.so` outputs;
`rmdir /S` and Node `rmdir` fail on empty dirs that `cmd rmdir` accepts).
Working recipe: stop Gradle/Kotlin daemons, pre-delete every module's
`intermediates/{merged_native_libs,library_and_local_jars_jni,merged_jni_libs}`
before `assembleRelease`, and retry. One local-only patch was needed:
`expo-constants/scripts/getAppConfig.js` gained `mkdirSync(destinationDir,
{recursive:true})` in `node_modules` — reinstalling dependencies loses it
(next `npm ci` on this machine fails `:expo-constants:createReleaseExpoConfig`
with ENOENT until reapplied). Retry-until-success looping alone did not
converge in 18 attempts; the pre-clean did (2m33s). Admin Defender exclusion
for this repo would remove the class of failure; it was not available.

**Verified:** 442 tests / 38 suites (8 new in `updates.test.ts`), `tsc`,
`expo lint`, prettier clean; web export builds with the new modules
(30 SW precache files); `core:verify` unaffected (30 providers).

---

## 22. Player bars, stable captions/viewport, 1080p default, measured load optimisations (2026-12-23)

All timings below were measured before/after with the same scripts
(Playwright/Chromium on web; uiautomator polling + logcat `[swift-perf]`
instrumentation on the Pixel_6 x86_64 emulator, Spider-Man: Brand New Day
Android / Fight Club web). Perf instrumentation was temporary and stripped
before commit; the shipped code paths are otherwise identical.

**Measured results**

| Path | Before | After |
|---|---|---|
| Android Play → first frame (2 runs each) | 12,810 / 13,154 ms (resolve→apply 10,486 / 11,314 ms) | **1,989 / 1,874 ms** (replayed batch at 0–2 ms, start at 3–4 ms) |
| Web Play → first frame (2 runs each) | 2,645 / 2,357 ms | 2,097 / 1,806 ms |
| Android cold shelf paint (logcat stages) | 3,124 / 3,377 ms (filter 2,172 / 2,379 ms in two passes) | **467 / 632 ms provisional**, filtered replacement at 2,139 / 2,247 ms |
| Android cold hero | 843 ms | 407 ms (same run variance; pools-bound) |
| Web Home shelves / Detail | 638 / 621 ms, ~410 ms | 435 / 428 ms, ~410 ms (Home variance-affected) |

- **D75** | **Early-batch playback start with replay to late joiners** |
  The session now passes `onBatch` and starts on the first suitable batch
  (ranked unverified) instead of awaiting the full fan-out + verify pass;
  the final verified list merges around the playing source by URL
  (audio-reject ranks remapped by URL). First attempt measured **no batch
  at all**: the Detail prefetch emitted its first batch before the player
  mounted and it was never replayed. `SharedRequest` now stores the latest
  non-final batch and replays it to listeners that join late (unit-tested
  in `runtime.test.ts`), and every caller shares one fan-out. Start →
  first-frame stayed ~1.9–2.4 s (the 2 s `bufferForPlaybackMs` floor), so
  the win is entirely the removed resolve wait: 12.8–13.2 s → 1.9 s.
- **D76** | **Home shelves paint provisional, then filtered** | Cold
  stage logs: pools ~0.5–1.6 s, mature filter ~1.6–2.3 s. `loadShelf`
  gains `paintFirst`: provisional ranking (with cached-known-blocked
  titles dropped via the new synchronous `cachedExternalId` +
  `dropKnownBlocked`) paints immediately; the single merged filter pass
  (pools + trending together, also in Discover browse) replaces it when
  it lands. Merging alone was measured neutral (2,095/2,301 ms vs
  2,172/2,379 ms split) — kept for the dedupe, not the speed. Tradeoff:
  on a first-ever cold launch, a title whose severity is not yet cached
  can appear provisionally for ~1.7 s before being dropped; repeat
  launches pre-mask from the parental cache. Discover keeps blocking
  filter-then-paint (grid reshuffle mid-scroll judged worse than the wait).
- **D77** | **Buffer depth for comfortable 1080p** | Native ExoPlayer:
  `minBufferMs` 12 s → 20 s, `maxBufferMs` 50 s → 90 s,
  `bufferForPlaybackAfterRebufferMs` 4 s → 3 s (start threshold unchanged
  at 2 s). Web hls.js: `maxBufferLength` 60, `backBufferLength` 60.
  Honest scope: startup timings above did not isolate a stall reduction
  (no stall events captured in either harness); the change targets
  mid-play rebuffering at 1080p bitrates and costs memory only when the
  network runs ahead.
- Player system bars: `orientation.hideBars()/showBars()` (immersive,
  status + navigation) wired into the player mount/unmount (7.3, finally
  landed — §17 listed it missing). Verified on the emulator: system
  "Viewing full screen" immersive hint + clean frame with no clock or
  gesture pill.
- Captions: `bottom` is now constant (`insets.bottom + 132`) instead of
  `controls && !locked ? +132 : +24` — captions no longer jump when the
  controls show/hide or lock engages. Code-verified; no device visual
  captured (captions default off; no cue was driven in automation).
- Android default quality is now **1080p** (`DEFAULT_SETTINGS` native
  branch, web stays Auto). Verified on device from a fresh install:
  Settings → Video quality reads `1080p`. A stored explicit choice (incl.
  an old install's persisted Auto) is preserved — defaults only apply
  where nothing was stored. First-frame at forced 1080 measured within
  the after-runs above (start→frame ~1.9 s, dominated by the 2 s buffer
  floor, not the rendition).
- Mobile viewport: `html/body/#root` now `height: 100svh` (after the
  `100%` fallback) in `public/index.html`. `svh` is the small-viewport
  size and does not change when mobile Chrome shows/hides its URL bar,
  so the shell (tab bar included) no longer shifts while scrolling
  Discover. Playwright viewport resizes cannot simulate URL-bar dynamics
  (both builds resize there), so this is verified by spec + shipped CSS,
  not by the emulation.
- Home prefetch triggers completed (16.7): first hero slide and first
  Continue Watching entry warm once per mount via the shared request.

**Release:** production OTA published 2026-12-23 (Android runtime
`99803a1b…`, update `01a2a38d-3564-77e5-b09e-0c17d1c71fd4`) — all changes
are JS/CSS over native modules already in v1.0.0, so installed apps receive
them on next launch. The preview channel's earlier marker-text test update
(`01a2a344-…`) remains there until the next preview publish overwrites it.

**Verified:** 443 tests / 38 suites, `tsc`, `expo lint`, prettier clean;
web export + SW build pass; Android x86_64 release builds pass and the
optimised build was measured above (instrumentation stripped after).

---

## 23. Quality-by-height, auto-apply updates, captions down, float filter, Cloudflare fix (2026-12-24)

- **D78** | **Quality menu picks a height, not a server** | The menu now
  lists `Auto` + each distinct height any source can serve
  (`qualityOptions`). Picking one builds `heightQueue`: every server that
  can serve that height in ranked (most-promising-first) order, then lower
  heights descending, then the rest; failures walk the queue by URL
  (survives the final-batch merge). Queue attempts use a 4 s first-frame
  guard (`FIRST_FRAME_RETRY_MS`) instead of 7.5 s so a dead 1080p server
  fails over fast; the rendition cap is set before the load as before.
  This replaces the per-source `·S2` steps (D34 superseded). The ~2 s
  goal is bounded by the 2 s `bufferForPlaybackMs` floor plus however
  fast the first working server errors/answers — measured web
  Play→first-frame for Fight Club remained ~1.8–2.1 s (§22 method).
- **D79** | **Updates apply themselves; manual paths remain** | A
  downloaded OTA reloads automatically when ready and the player is
  closed (deferred via nav subscription until it closes; once per ready
  state, failures fall back to the manual tap). A waiting service worker
  auto-applies the same way (`SKIP_WAITING` after 800 ms idle, deferred
  over the player) instead of the tap-to-reload banner. Settings →
  App updates still checks/applies manually. The APK path stays manual:
  Android requires the user's installer confirmation regardless.
- **D80** | **Captions sit low and fixed** | Constant
  `insets.bottom + 64` (was +132 after §22; reported too high). Verified
  on the web build by screenshot + DOM measurement: caption
  `bottomGap = 64` with controls visible, text just above the seek bar.
  Expo Go cannot run this app (Metro log: `Failed to get NitroModules` —
  MMKV v4 is Nitro-based and absent from Expo Go), and the emulator's
  streamed install currently fails with an empty reason, so no device
  caption screenshot exists; the offset logic is shared code and the
  web measurement covers it. Also wired the previously dead F52 setting:
  the player's captions auto-select the Settings caption language once
  subtitles exist, unless the user picked manually this session.
- **D81** | **Discover filter is the float window everywhere** | The
  compact bottom-sheet variant is gone from Discover: every window now
  gets the centred floating card (same spring scale/dim/frost as the
  player menus, shared `Sheet` float). Verified by web screenshot at
  390×844: centred card, footer inside, tab bar dimmed below.
- **D82** | **Cloudflare deploy fix: wrangler.jsonc owns the upload** |
  The Git-connected deploy failed at `wrangler deploy`:
  `Invalid _redirects configuration: Line 1: Infinite loop detected
  (100324)` — Workers Static Assets rejects the `/* /index.html 200`
  splat. Added `wrangler.jsonc` (`assets.directory: dist/web`,
  `not_found_handling: single-page-application`, no binding — dry-run
  caught that assets-only Workers reject one), removed the splat rule
  from `public/_redirects` (comment left), and documented the dashboard
  settings in `docs/release.md` (build `npm run export:web`, deploy
  `npx wrangler deploy`). Validated locally: export builds `dist/web`
  and `wrangler deploy --dry-run` reads 61 files clean. Note the
  auto-setup path also exported to bare `dist` with the template
  `sw.js` (no precache) — the repo config prevents that branch.
- **D83** | **`.gitignore` is a fingerprint source — do not touch it
  casually** | Adding the `.wrangler/` ignore lines changed the Android
  fingerprint (`99803a1b…` → `709358d6…`, bisected locally with
  `@expo/fingerprint`), which would have stranded every v1.0.0 install
  from OTA. Reverted (wrangler state now ignored via local
  `.git/info/exclude`); hash restored and verified before republishing.
  Two orphan publishes exist on the wrong runtime (production
  `01a2a71a…`, preview `01a2a71b…`) — harmless, no build carries that
  runtime. `.fingerprintignore` (wrangler/web-deploy files) added as a
  guard; it does not cover `.gitignore` itself.

**Release:** production OTA `01a2a71d-f28f-75bf-b253-8187c85d43a4`
(Android runtime `99803a1b…`, matches v1.0.0) published 2026-12-24.
Cloudflare redeploys on push via the Git connection.

**Verified:** 445 tests / 38 suites, `tsc`, `expo lint`, prettier clean;
web export + wrangler dry-run pass; caption position measured in DOM
(64 px) with controls visible on web.

---

## 24. Phase 11 — GitHub Pages deployment and CI (2026-12-24)

The account was renamed `OznayLeaf` → `safhaat` and, at the user's request,
`architecture.md` §28 was changed once: web deployment is GitHub Pages
instead of Cloudflare Pages. Decisions continue the §23 sequence.

- **D84** | **GitHub Pages via Actions, subpath build** | Pages enabled by
  API (`build_type=workflow`, `https://safhaat.github.io/Swift-Rewrite/`).
  `experiments.baseUrl: '/Swift-Rewrite'` (env override `SWIFT_BASE_URL=`
  for root local previews); router strips/prefixes the base by URL
  detection (unit-tested); service worker scope-relative end to end
  (registration URL, precache `./…` from `make-sw.mjs`, scope-derived
  paths in `sw.js`); manifest URLs relative; `index.html` public refs
  base-prefixed. No `_headers`/`_redirects` on Pages: CSP is a meta tag
  (frame-ancestors unenforceable — recorded deviation), SPA fallback is
  the workflow's `404.html` copy. `wrangler.jsonc` and `public/_redirects`
  deleted. Verified live: root 200, `/movie/550` serves the app shell
  (404 status, Pages semantics), `sw.js` precache scope-relative;
  Playwright smoke (home/discover/movie at the subpath) passes locally
  and in CI.
- **D85** | **Fingerprint stability across build machines** | The first
  CI-built APK carried runtime `450a8d4d…` vs local `6422c9ef…` from the
  same commit: Gradle creates `android/local.properties` (absolute SDK
  path) during CI builds, and the fingerprint sourcer hashes it.
  Bisected locally with `@expo/fingerprint`: `.gitignore` is itself a
  source (§23 incident), `android/gradle.properties` carries the signing
  path/passwords. Fixes: relative keystore path in `signing.properties`
  (plugin + workflow) and `.fingerprintignore` entries for
  `android/{gradle.properties,local.properties,.gradle,.kotlin}`.
  Rebuilt v1.0.1 asset embeds `6422c9ef…` (verified from
  `assets/fingerprint`); production OTA `01a2a767…` published for that
  runtime so local- and CI-built v1.0.1 installs converge. Orphan
  publishes on dead runtimes (`709358d6…`, `450a8d4d…`) are harmless.
- **D86** | **Release workflow verified live; CI branch bug fixed** |
  Tagging `v1.0.1` triggered `.github/workflows/release-apk.yml`
  end-to-end (prebuild → signed arm64 build → release upload, secrets
  `SWIFT_KEYSTORE_BASE64`/`SWIFT_STORE_PASSWORD`/`SWIFT_KEY_PASSWORD` set
  from the local keystore without printing values). Its first asset was
  replaced by the D85-corrected local build (single asset
  `swift-1.0.1-arm64-v8a.apk`, 31.4 MB, signer `cbbab0d0…`,
  SHA-256 `16FAC711…` for the local build — the CI build differs only in
  packaging). Also found: `ci.yml` triggered on `[main]` while the
  default branch is `master`, so CI had never run; fixed to `[master]`
  and the new Playwright e2e step added there.

**Verified:** 447 tests / 38 suites, `tsc`, `expo lint`, prettier clean;
Pages deploy workflow succeeded on push (`51551358268`); live site +
deep link checked over HTTPS; release workflow succeeded on the v1.0.1
tag; `/releases/latest` returns v1.0.1. Phase 11 acceptance met except
the device matrix (Phase 12): PWA install on real iPhone/Android-browser
hardware still pending.

**Correction (same day):** CI's first real run (after the `main`→`master`
trigger fix) failed `format:check` on 15 files of pre-existing drift —
CI had literally never run before. Formatting them included
`plugins/withAndroidSigning.js`, a fingerprint source, which moved the
runtime again (`6422c9ef…` → `9e2212d8…`). The v1.0.1 asset was rebuilt
and replaced in place (SHA-256 `ADC85742…E5DA564`, embedded fingerprint
verified `9e2212d8…`) and production OTA republished as `01a2a76d…` for
that runtime. Lesson (extends D83): any edit to a fingerprint source —
`.gitignore`, `plugins/*`, `app.config.ts`, `assets/*`, the generated
`android/` tree's non-ignored files — needs a new APK baseline, however
trivial the edit looks. CI is green again after the formatting commit
(verify step-by-step in the run log).

---

## 25. Stable mobile viewport, PWA lockdown, adaptive icon (2026-12-24)

- **D87** | **Viewport height is pinned in JS, not CSS** | On the user's
  phone the `100svh` shell still shifted when Chrome hid its URL bar
  (screenshots: tab bar and content both moved). `public/viewport-fix.js`
  (sync, in `<head>`, precached) pins `html`/`body`/`#root` height at
  load and re-applies only on a *stable* width change (250 ms debounce):
  height-only changes (URL bar, keyboard) never resize the shell, so the
  tab bar and the player overlay cannot be pushed around. Measured with
  CDP device-metrics resize (390×844 → 390×960): root and tab-bar bottom
  unchanged (844 / 824), after two false starts — RN-Web re-sizes `#root`
  itself on resize, hence the `!important` pin rule. Playwright's plain
  viewport resize cannot simulate URL-bar dynamics (it redefines `svh`);
  the CDP metrics override can, and the pin holds there.
- **D88** | **PWA fullscreen, no zoom, no selection — with platform
  limits stated** | Manifest `display: fullscreen` (fallback standalone):
  an *installed* PWA on Android then runs without system bars; iOS Safari
  has no true fullscreen PWA mode (standalone + `black-translucent`
  status bar is the ceiling there), and a browser *tab* can never hide
  Chrome's own bar from page code (only the Fullscreen API on a gesture,
  which the player button already uses). Viewport meta now carries
  `maximum-scale=1, user-scalable=no` (honored on Android Chrome; iOS
  Safari ignores `user-scalable=no` since iOS 10 — accessibility limits
  are the platform's, documented not hidden). Text selection is off
  globally except in real text fields (`user-select:none` +
  `-webkit-touch-callout:none` on body).
- **D89** | **Adaptive icon foreground with safe-zone padding** | The
  launcher icon used the full-bleed artwork as its adaptive foreground,
  so the triangle overflowed the 66% safe zone and looked zoomed and
  off-centre. Generated `assets/images/icon-foreground.png`: the
  triangle cut out by luminance alpha, scaled to 600 px and centred on
  a 1024 transparent canvas (visually verified), over the existing
  `#0A0A0C` adaptive background. Legacy `icon.png` unchanged.
- **D90** | **Fingerprint: `.gitignore` line endings diverged local vs
  CI** | The first CI-built v1.0.2 APK embedded `de6fb409…` vs local
  `8520226f…`. Bisected with `@expo/fingerprint`: after excluding
  `android/gradle.properties` + `local.properties` (machine paths), the
  remaining divergence was `.gitignore` itself — CRLF in the Windows
  working tree (`git ls-files --eol`: `w/crlf`), LF in CI. `.gitignore`
  is now in `.fingerprintignore` (housekeeping, not runtime code), the
  signing store path is relative in both local properties and the
  workflow, and the common runtime is `4003d214…`: rebuilt asset
  verified to embed it, replaced in the v1.0.2 release (SHA-256
  `2C531AE4…39D7`), production OTA `01a2a787…` published for it. Next
  tag's CI asset should embed the same value — confirmation pending
  that natural next release, by construction of the exclusions.

**Release:** v1.0.2 (versionCode 3) published on GitHub Releases;
production OTA `01a2a787-a48a-7f68-abf7-ffeadd1fdb42` for runtime
`4003d214…`. Web changes deploy via the normal Pages push.

**Verified:** viewport stability under CDP metrics resize (root/tab
unchanged, screenshot inspected); icon foreground visually inspected;
447 tests, `tsc`, lint, prettier clean. Still pending: device caption
screenshot (emulator streamed installs fail with an empty reason and
Expo Go cannot load NitroModules — §23), real-device PWA install matrix
(Phase 12).

---

## 27. Static adaptive icon, animated viewport tracking, updater hardening (2026-12-24)

- **D98** | **Icon: static artwork as the adaptive foreground** | The
  no-adaptive variant (D89 reversal in §26) still read wrong on the
  user's launcher, so the final form is the simple one the user asked
  for: `adaptiveIcon.foregroundImage` is the plain static
  `assets/images/icon.png` — the same artwork the website/PWA icons are
  generated from — full-bleed into the launcher mask. The padded
  transparent foreground is deleted.
- **D99** | **Viewport: track the visual viewport, animated** | Both
  predecessors failed on the user's Chrome: `100svh` and the JS pin
  leave the shell shorter than the grown viewport, so the tab bar and
  player overlay float up with space below. The shell now fills the
  dynamic viewport and `viewport-fix.js` eases the pinned
  `html/body/#root` height after `visualViewport.height` every frame
  (rAF lerp 0.25, no debounce): movement starts immediately and glides
  ~250 ms, matching the browser's own toolbar animation. Measured by
  CDP metrics resize sampling: 844→873→951→960 px across ~200 ms with
  the tab bar glued to the bottom throughout; settle-grow and
  width-tolerance logic from §26 kept. The fixed Backdrop extension is
  removed (the root always fills the viewport now, so no strip exists).
- **D100** | **Updater cannot offer the installed version** | Three
  guards, each closing a real false-positive class: an unreadable
  native version never offers (was falling back to `0.0.0` = always
  newer); the `versionCode:` footer only counts on an exact marketing
  tie with a plain-integer native build string (a versionName-shaped
  string parses to 1 and would fire forever) — extracted to the pure,
  tested `isNewerBuild`; and returning from the system installer
  forces an unthrottled recheck instead of serving the stale
  `available` phase for up to 6 h. The v1.0.3 release body also turned
  out to have lost its footer during notes generation; the release
  workflow now appends `versionCode: N` when absent and skips its
  upload when a manually published asset already exists.
- **Deleted:** `reference/` (the Rust/Slint submodule) and
  `CINEPRO_INTEGRATION_REPORT.md` (superseded snapshot, §20), per the
  user. Historical scripts that read `reference/` no longer run; app,
  CI and tests never depended on it.

**Release:** v1.0.5 (versionCode 6) published on GitHub Releases
(asset verified: fingerprint `ea70c500…` embedded = locally computed,
signer `cbbab0d0…`, SHA-256 `868A6632…60BD`); production OTA
`01a2a7eb-fe8f-75a6-a31b-39838cbdd7d2` for runtime `ea70c500…` (the
v1.0.3/v1.0.5 shared runtime, so v1.0.3 installs receive it directly).
CI-built assets still diverge on fingerprint (D94) — the local build
remains the release asset of record and the workflow now defers to it.

**Verified:** 450 tests / 38 suites, `tsc`, lint, prettier clean;
viewport animation sampled under CDP resize (below); web export +
smoke pass. Still pending: device caption screenshot (§23), real-device
PWA matrix (Phase 12).

---

## 28. Bottom-anchored shell, shelf fades, quality position keep (2026-12-24)

- **D101** | **The shell is bottom-anchored; the pin and dvh-fill are
  both gone** | User report after §27: with the animated pin the navbar
  and player still jumped (app adjusts, Chrome brings the bar back —
  jarring oscillation). Root cause of the whole saga: a top-anchored
  fixed-height shell moves *with* the layout viewport's top edge when
  Chrome hides its bar. `#root` is now `position: fixed; bottom: 0;
  height: 100svh`: its bottom edge is pinned to the screen bottom, so
  showing/hiding the address bar cannot move the tab bar or player
  overlay at all (the exposed strip is at the *top*, over the page
  background, and the player root fills `100dvh` on web so playback
  always covers the visible screen). `viewport-fix.js` deleted.
  Measured under CDP metrics resize in both load directions with the
  previous build, and re-verified after: root/tab bottom pixel-stable
  while the viewport grows 844→960.
- **D102** | **Shelf posters fade at the strip edges** | Partial cards
  at the strip bounds were hard-clipped by the scroll viewport's edge
  (user screenshot: a sliced poster with a visible frame line).
  28 px `LinearGradient` fades (#0A0A0C → transparent) now overlay both
  strip edges beneath the chevrons; verified by web screenshot
  (posters dissolve into the page instead of being cut).
- **D103** | **Quality switching keeps position; current quality is not
  re-selectable** | Two reported player bugs: (a) the menu let users
  re-pick the height already playing, restarting the load; (b) switching
  quality restarted from the beginning on some sources. (a) The menu
  pick is now a no-op when it equals the current `qualityHeight`. (b)
  The session records the requested start position per load and, once
  playback reports a position far from it while unbuffered, issues a
  corrective `seek` — some sources ignore load-time `startPosition`,
  which silently reset quality switches and fallbacks to zero. Manual
  seeks clear the pending correction.

**Release:** v1.0.6 (versionCode 7) published on GitHub Releases
(local build of record: embedded fingerprint `ea70c500…` verified =
locally computed — the config is back to the v1.0.3 shape, so v1.0.3
installs share this runtime; SHA-256 `36018EAA…D4927`); production OTA
`01a2a7fd-f5b3-7c3d-95a0-b117325f1305` for runtime `ea70c500…`.
The tag-triggered workflow will skip its upload (manual asset present)
and only append the versionCode footer if absent.

**Verified:** 450 tests / 38 suites, `tsc`, lint, prettier clean;
viewport anchoring measured (CDP); shelf fades screenshot-verified on
web. Still pending: device caption screenshot (§23), real-device PWA
matrix (Phase 12).

---

## 26. Static icon, dynamic-viewport shell, updater hardening (2026-12-24)

- **D95** | **Static launcher icon only** | The padded adaptive
  foreground (D89) still read oversized on the user's launcher, so the
  adaptive treatment is gone entirely: no `adaptiveIcon` in
  `app.config.ts`, Android uses the plain static `icon` — the identical
  artwork the website/PWA icons are generated from. (Launcher icon
  caches can keep showing the old bitmap after an update; a cache
  clear/reboot is the next suspect if it persists, not the asset.)
- **D96** | **Shell fills the dynamic viewport; the JS pin is deleted** |
  Both predecessors failed on the user's Chrome: `100svh` and the JS
  height pin keep the root at the small-viewport height, so when the
  address bar hides and the layout viewport grows upward, the whole
  pinned shell (tab bar, player overlay) floats up with dead space
  below. The shell now uses `100dvh` + `position: fixed; inset: 0` on
  `#root`: it always fills the visible viewport, so bottom-anchored
  chrome stays glued to the physical bottom and the player always
  covers the screen. Measured under CDP metrics resize: root tracks
  the viewport (844→960) and the tab bar bottom tracks it too
  (824→940, always 20 px above the edge), screenshot inspected.
  `viewport-fix.js` and the fixed Backdrop extension are removed.
- **D97** | **Updater cannot offer the installed version** | Hardened
  `apk.check()` behind a pure, tested `isNewerBuild`: marketing compare
  first; the `versionCode:` footer only counts on an exact marketing
  tie with a plain-integer native build string (a versionName-shaped
  string parses to 1 and would false-fire forever); an unreadable
  native version never offers. Returning from the system installer
  now forces an unthrottled recheck so a just-installed build stops
  offering itself. Root-cause context: the v1.0.3 release body carried
  no footer at all (notes generation dropped it), so the release
  workflow now appends `versionCode: N` when absent and skips its
  upload when a manually published asset already exists.
- **Fingerprint:** config/icon changes moved the local runtime to
  `429ac3a1…`; the CI asset from the tag-triggered workflow is expected
  to diverge again (D94 unresolved — autolinking/generated-tree
  contents remain the suspects), so the local build (embedded
  fingerprint verified `429ac3a1…`, SHA-256 `12DE30B8…CCE29`) is the
  v1.0.4 release asset of record and production OTA `01a2a7c9…` was
  published for that runtime.

**Verified:** 450 tests / 38 suites, `tsc`, lint, prettier clean;
viewport fill measured in both resize directions; web export + smoke
pass. Still pending: device caption screenshot (§23/§25 notes), real-
device PWA matrix (Phase 12).

---

## 26. Static icon, viewport pin v2, PWA lockdown (2026-12-24)

- **D91** | **One static icon everywhere** | The padded adaptive
  foreground (D89) still read as oversized on the user's launcher, so
  the experiment was reverted: `adaptiveIcon.foregroundImage` is the
  plain `assets/images/icon.png`, identical to the legacy and browser
  icons; `icon-foreground.png` deleted. (Launcher icon caches can also
  keep showing the old bitmap after an update — if it persists, a
  launcher cache clear/reboot is the next suspect, not the asset.)
- **D92** | **Viewport pin v2: min-tracking, settle window, backdrop
  extension** | The v1 pin (fixed height, width-change only) still
  shifted on the user's Chrome and left a dead black strip in the PWA
  (screenshots 2026-12-24). Rewritten: installed PWAs
  (standalone/fullscreen) are **not pinned at all** — their viewport is
  stable, and pinning a transient launch height caused the strip. In
  browser tabs the pin tracks the URL-bar-visible height: growth is
  ignored, a shrink under 140 px is adopted once (bar appearing after a
  hidden-bar load), the first 2 s may grow (launch transients), and
  width changes need >20 px sustained for 250 ms (scrollbar/transient
  immunity; keyboard-height shrinks never re-pin). The exposed strip is
  filled by making `Backdrop` `position: fixed; height: 100dvh` on web.
  Measured via CDP metrics override both ways (load at 844 → grow 960 →
  shrink 844; load at 960 → shrink 844 → grow 960): root and tab bar
  pixel-stable in every leg. The player overlay sits inside the same
  pinned root, so it inherits the stability.
- **D93** | **PWA fullscreen/zoom/selection, stated per platform** |
  Manifest `display: fullscreen` (installed PWA on Android hides system
  bars; browser tabs cannot hide Chrome's bar from page code, and iOS
  has no true fullscreen PWA mode — standalone is its ceiling).
  `maximum-scale=1, user-scalable=no` (honored on Android Chrome;
  ignored by iOS Safari since iOS 10). `user-select: none` everywhere
  except text fields, plus `-webkit-touch-callout: none`.
- **D94** | **CI fingerprint divergence persists; local build is the
  release of record** | The v1.0.3 CI-built APK embedded `be001d1c…`
  vs local `ea70c500…` despite the D85/D90 exclusions (`.gitignore`
  line-endings and `android/` generated state ruled out one by one:
  excluding the whole `android/` tree did not change the local hash,
  and no machine paths exist in the autolinking/config contents —
  remaining suspects are generated-tree contents at CI build time).
  Shipped pattern unchanged: rebuild locally (embedded fingerprint
  verified `ea70c500…`, SHA-256 `32BA6431…DBE7BA`), replace the release
  asset in place, publish production OTA `01a2a7b3…` for that runtime.
  The release workflow itself is verified working (tag → signed APK →
  release); its asset is replaced until the divergence is root-caused.

**Verified:** viewport scenarios above (Playwright/CDP, both load
directions); 447 tests, `tsc`, lint, prettier clean; v1.0.3 release
asset fingerprint + signer verified after replacement.

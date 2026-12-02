# Swift — engineering notes

Running log. Decisions are numbered `D<n> | decision | why`; findings record what
was **measured**, never what was assumed. Sections are appended per phase.

Status: **Phase 0 complete and hardened** (§4, §4.9), **Phase 1 built, measured and
reviewed** (§7, §8), **Phase 2 complete and measured** (§9), **Phase 3 complete and
measured** (§10) and **Phase 4 complete and measured** (§11). Phase 5 has not started.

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
| `ref-castletv` | 720p HLS, `img1.hscow.com` | **yes**, 4.8 s (`currentTime` 0.17) | frame visible, `docs/playback-castletv.png` |
| `ref-vixsrc` | 720p HLS, `vixsrc.to` | **yes**, 5.0 s (`currentTime` 0.09) | frame visible, `docs/playback-vixsrc.png` |
| `ref-4khdhub` | 1080p MKV, `files.jiomovies.workers.dev` | **yes**, 6.9 s (`onLoad` duration 8341.06 s of media) | screen reads *playing 3/3 · ref-4khdhub*, `docs/playback-4khdhub.png` — the frame at t=0.25 s is black because the film opens on black |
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
| No CinePro provider returning sources | measured, 0/17 on three runtimes — upstream, §4.6. The reference adapters now serve this layer: 7 in the bundle; device playback 2026-11-29 rendered a first frame for 2 of the 6 candidates (CastleTV 4,886 ms, VixSrc 4,255 ms), the other four answering 403/429/connection-failed (`core/out/playback-android.json`, `docs/playback-android-2026-11-29.png`) |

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

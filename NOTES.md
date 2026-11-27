# Swift — engineering notes

Running log. Decisions are numbered `D<n> | decision | why`; findings record what
was **measured**, never what was assumed. Sections are appended per phase.

Status: **Phase 0 done except the on-device half of the spike** (needs the
emulator/phone; see "Pending measurements"). Phase 1 has not started.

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
| Browsers for the web matrix | Chrome 158 and Edge present; headless Chromium driven over CDP |
| Test device | AVD `Pixel_6` (user starts it), x86_64 |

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

---

## 3. Engine build (measured)

`node core/build.mjs`:

| Step | Result |
|---|---|
| Vendor | `98ba005f…` checked out, dependencies installed with `npm ci` |
| Audit | **17 of 17 providers pass**, 0 excluded. No `fs`/`net`/`http`/`child_process`/`worker_threads`/native addon/browser automation anywhere |
| Bundle | `core/out/swift-core.js` = **197,344 bytes (192.6 KiB)**, ESM, minified, `target es2020` |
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

### 4.4 Android dev build (measured)

| Step | Result |
|---|---|
| `npx expo prebuild -p android --clean` | pass; `android/app/src/main/java/cc/swift/MainActivity.kt` |
| `:app:assembleDebug -PreactNativeArchitectures=x86_64` | **BUILD SUCCESSFUL** in 1m14s, `app-debug.apk` = 77.7 MB |
| `:app:assembleDebug` (all four ABIs) | **fails** at `:app:buildCMakeDebug[arm64-v8a]` |
| `npx expo export --platform android` | pass: 616 modules → 2 MB Hermes bytecode, so Hermes accepts the engine bundle |

The all-ABI failure is Windows `MAX_PATH`, not our code:

```
ninja: error: mkdir(rngesturehandler_codegen_autolinked_build/CMakeFiles/
  react_codegen_rngesturehandler_codegen.dir/D_/sr/node_modules/react-native-gesture-handler/
  shared/shadowNodes/react/renderer/components/rngesturehandler_codegen): No such file or directory
```

`D:\sr\android\app\.cxx\Debug\6m4s3k1u\arm64-v8a` (48) + 1 + 211 characters of relative
path = **260**, one over the 259-character limit. The x86_64 staging directory is 3
characters shorter (257), which is exactly why that ABI builds and arm64 does not.
`LongPathsEnabled` is already `1`, but CMake 3.22's bundled `ninja` does not use the
long-path APIs. Cleared staging dirs and a rebuild reproduce it.

Workaround used for the emulator (documented as `npm run android:x86`):
`./gradlew :app:assembleDebug -PreactNativeArchitectures=x86_64`, then
`npx expo run:android --binary android/app/build/outputs/apk/debug/app-debug.apk`.

**Open item for the first physical-phone build**: shorten the path. Either move the
project to a shorter root (two characters would be enough) or move the CMake staging
directory through a config plugin in `plugins/`. Both are outside Phase 0.

### 4.5 Crypto cost

Not yet measured on Hermes — that is the one number Phase 0 still owes. The
spike screen benchmarks exactly what the providers do (PBKDF2 50k SHA-256,
PBKDF2 100k SHA-512, AES-CBC 64 KiB round trip, AES-GCM 4 KiB, HMAC-SHA512,
SHA-256) and reports `native` vs `lite` so the §16.4 threshold (400 ms per
crypto step → switch to the Kotlin module) can be applied from the device run.

---

## 5. Pending measurements and deliberate omissions

1. **On-device spike** (Hermes): provider timings, polyfill inventory, header
   behaviour of RN `fetch`, crypto benchmarks. The screen exists
   (`src/engine/SpikeScreen.tsx`); it needs the emulator.
2. **Android allowlist**: `core/providers.allowlist.json` currently lists 0
   Android providers because there is no device matrix yet; `node scripts/provider-matrix.mjs allowlist`
   regenerates it as soon as `core/out/matrix.android.json` exists. Until then the
   file records `untested` rather than assuming Node parity.
3. **`react-native-video` header hand-off** (§24 item d): deferred to Phase 8 (D12).
4. **Deployed Cloudflare preview** (§24 item c): deployment is Phase 11. The
   browser measurement ran in real Chrome from a loopback `http://` origin, which
   reproduces CORS and forbidden-header rules but not the `https`-page
   mixed-content rule. Re-measure on the real origin in Phase 11.
5. **arm64 Android builds** need the MAX_PATH fix in §4.4 before a physical phone can be targeted.
6. **`npx expo start --web`**: verified that the server answers on
   `http://127.0.0.1:8081` (HTTP 200) and that `expo export --platform web`
   produces a 664 KB bundle containing the engine. The page itself has not been
   opened in a browser (the user does that).

---

## 6. Phase 0 acceptance

| Item | State |
|---|---|
| Scaffold (Expo 58, strict TS, lint, jest, folder layout, NOTES, README, `reference/`) | pass |
| `npm run core` builds vendor → audit → shim → bundle | pass (17/17, 192.6 KiB) |
| `core/out/matrix.*.json` committed | pass (node + web) |
| `providers.allowlist.json` filled from measurements | pass, with Android `untested` until the device run |
| Engine plan recorded with numbers | pass (D4, §4.3) |
| Dev build compiles for the emulator ABI | pass (§4.4, `app-debug.apk` 77.7 MB) |
| Dev build boots on a device | **pending — user step** |
| `npx expo start --web` boots in a browser | server verified; page **pending — user step** |

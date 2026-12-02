# Swift

A Netflix-style movie and TV app: near-black canvas, one blue accent, white
primary pills, a blurred copy of the current artwork behind every page.

- **Android**: native app (Expo prebuild + development builds, not Expo Go),
  sideloaded as a personal APK.
- **Web / PWA**: the same React Native codebase exported as a static SPA.

Catalog data comes from TMDb. Stream sources come from CinePro Core's provider
logic running **locally** — in the app on Android, in the browser on web. There
is no backend, no proxy and no server of any kind.

`architecture.md` is the full specification. `reference/` holds the original
Rust + Slint app as read-only material.

## Status

**Phase 0** (scaffold + engine feasibility spike) is complete and measured on Node,
headless Chromium, Firefox and the Android emulator, and the hardening pass on 2026-11-29 is
recorded in `NOTES.md` §4.9. The reference app's resolver adapters are part of the portable
core (7 in the bundle; on the device CastleTV and VixSrc render a frame, and CastleTV is the
one adapter a browser can drive end to end).

**Phase 5** (Discover: chapter 14, section 25.3) is the catalogue browser: the
search field with its 320 ms debounce and trailing-year rule, the five filter groups in
a spring sheet on touch and an anchored popover on a desktop window, the ranked default
view, the filtered view and TMDb-relevance search, and an endless grid that adapts its
column count to the window and loads its own next page. `NOTES.md` §12 has the numbers
and the decisions, the screenshots are in `docs/phase5/`, and `phase5:web` runs 71 checks
in Chromium.

**Phase 6** (Settings: chapter 18, section 25.3) is the preferences screen: every row,
picker (spring sheet on touch, anchored popover on a pointer-fine window), switch and the
restore-defaults pill, the recommendation inputs that re-run Home and Discover, the
Animations switch driving the motion store, the web-only persistence note and the
diagnostics copy, and the seven-tap hidden Engine Lab with the measured provider matrix.
`NOTES.md` §13 has the numbers and the decisions, the screenshots are in `docs/phase6/`,
and `phase6:web` runs 93 checks in Chromium.

**Phase 4** (Detail: chapter 15, section 25.3) gives every film and show a page:
the artwork header with Back and Save, the title block, Play/Save, the About and Episodes
tabs, season chips and episode rows with their watched eyes, the save toast, the open/close
motion, and the desktop two-column page with a poster column that sticks while the rest
scrolls. `NOTES.md` §11 has the numbers and the decisions, the screenshots are in
`docs/phase4/`, and `phase4:web` runs 71 checks in Chromium. Discover is still Phase 1's
placeholder, and the player is the Phase 3 stub (episode and queue shown, playback in
Phase 8). Prefetch is the seam Phase 7 fills.

**Phase 3** (Home: chapter 13, section 25.3) draws the featured pager, the four shelves and
their loading, error and offline states on top of the Phase 2 data layer. `NOTES.md` §10 has
the numbers and the decisions, the screenshots are in `docs/phase3/`, and `phase3:web` runs
50 checks in Chromium. Detail and Discover were Phase 1's placeholders until Phase 4.

**Phase 1** (shell, design system, platform adapters) is built and measured: the floating
tab bar on phones, a rail at 600 and a sidebar from 1024, the blurred-artwork backdrop layer,
navigation with Android Back and browser Back/Forward and deep links, and the `public/` PWA
skeleton. The three tab pages are empty placeholders until Phases 3-6 — the section headers are
already the reference app's. `NOTES.md` §7 has the numbers, the screenshots are in
`docs/phase1/`. A review pass on 2026-11-30 fixed six shell defects, tightened the keyboard
and overlay behaviour and removed the dead exports it found; §8 lists every finding with its
evidence, and `phase1:web` now runs 48 checks.

What an honest reading of the numbers says: the player side is solid (headers survive
redirects, keys and segments; HLS works in Chromium and Firefox; MP4 works everywhere), and
the provider side is the limit (their APIs and files are CORS-closed, need a `Referer`, or
rate-limit), which a client-side app cannot fix without the proxy this project refuses to add.

## Requirements

- Node 24, npm 11
- Android SDK + an emulator or device (for the Android target)
- No global Expo CLI: use `npx expo`

### Windows

The New Architecture's C++ object paths can exceed the 260-character limit. The fix is
committed as a config plugin (`plugins/withAndroidCmakeVersion.js`), which pins CMake
3.31.6 for Android builds on Windows; `android/` stays generated and survives
`prebuild --clean`. It needs two things from the machine, both already the default on
Windows 11:

1. **Long paths enabled** — `LongPathsEnabled = 1` under
   `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem`.
2. **CMake 3.31.6 in the SDK** — `sdkmanager "cmake;3.31.6"` (it ships ninja 1.12.1;
the SDK's default CMake 3.22.1 ships ninja 1.10.2, which is not long-path aware).

Root cause and measurements: `NOTES.md` 4.4. macOS and Linux are unaffected and are
not pinned to that CMake.

## Commands

```bash
npm start                 # Metro
npm run android           # development build on an attached device/emulator
npm run android:x86       # same, but builds only the emulator ABI (see NOTES.md 4.4)
npm run web               # dev server; open http://localhost:8081
npm run typecheck         # tsc --noEmit (strict)
npm run lint              # expo lint
npm test                  # jest

npm run core              # build the portable CinePro core into core/out/
npm run matrix:node       # provider matrix in Node (unrestricted baseline)
npm run matrix:web        # provider matrix in headless Chrome/Edge over CDP
npm run matrix:allowlist  # merge matrices -> core/providers.allowlist.json
npm run audit:reference   # audit reference/engine/resolvers with the same allowlist
npm run verify:streams    # fetch every source: HLS master, child playlist, first segment
npm run phase1:web        # shell acceptance in Chromium: 4 sizes, breakpoints, history, screenshots
npm run phase1:soak       # 200 tab switches + resizes + sheets: listeners, heap, history
npm run phase3:web        # Home acceptance in Chromium: 4 sizes, hero, shelves, library, offline
npm run phase4:web        # Detail acceptance in Chromium: 4 sizes, tabs, seasons, save, motion
npm run phase5:web        # Discover acceptance in Chromium: 4 sizes, filters, search, endless grid
npm run playback:web      # play the sources in Chromium/Firefox/WebKit (hls.js), controls first
npm run allowlist         # stream-verify + matrices + browser run -> providers.allowlist.json
npm run headers:chain     # header chain on the device: master, child, key, segment, redirects
npm run check:bundles     # release bundles must not contain the dev screens or hls.js (Android)
npm run matrix:all        # node + web + android + streams + browser + allowlist
npm run format            # prettier --write; format:check for the gate
npm run doctor            # npx expo-doctor
node scripts/android-matrix.mjs   # read the device spike out of logcat -> matrix.android.json
node scripts/android-playback.mjs # read the playback spike out of logcat -> playback-android.json
```

`npm run core` vendors CinePro at the pinned commit into `core/.vendor/`
(gitignored), audits every provider, bundles it with esbuild and writes
`core/out/swift-core.js`. `core/out/` is committed, so a fresh checkout needs no
network to build the app.

The web matrix needs Chrome or Edge; set `SWIFT_CHROME` to point at another
Chromium build.

## Layout

```
index.ts                  entry -> registerRootComponent(App)
src/app/                  App, Shell, nav store, URL mapping, Back handling, ErrorBoundary, boot
src/pages/                Home, Discover and Settings (headers only until Phases 3-6)
src/theme/                tokens, layout/useLayout/useInputMode, motion
src/ui/                   icons, Backdrop, TabBar, SideNav, Sheet, Popover, Pill, RoundButton,
                          Toast, Reveal, Spinner, page frame
src/platform/             insets and orientation adapters (native + web)
src/dev/                  Phase 0 diagnostic screens (unreachable; never in a release bundle)
src/engine/               validator, playback selection, spike runner
src/player/               HLS engine choice, web HLS loader, web player + generated allowlist
public/                   web shell: index.html, manifest, icons (copied into dist/)
core/build.mjs            vendor -> audit -> shim -> bundle
core/audit.mjs            the portability allowlist shared by both audits
core/shims/               @omss/framework, crypto and globals replacements
core/out/                 generated bundle, manifest, matrices, allowlist, audits
plugins/                  config plugins applied during prebuild
scripts/                  matrices, stream verify, browser playback, header chain, gates
__tests__/                jest: validator, HLS choice, crypto KATs, http, html, cinemeta, audit
reference/                the original app (read-only)
docs/                     screenshots used as evidence in NOTES.md
```

## Credentials

The TMDb credentials live in `src/data/tmdb/defaults.ts` (added in Phase 2) and
are readable by anyone who unpacks the APK or the website bundle. That is
accepted for this personal build; the config override in `app.config.ts`
(`extra.tmdbToken`, `extra.tmdbV3Key`) lets them be swapped without editing
source.

## Distribution

Personal sideloaded APK plus a static site. Stream sources are third-party and
the user is responsible for how they use the app.

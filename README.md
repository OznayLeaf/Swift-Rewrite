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

**Phase 0** (scaffold + engine feasibility spike). The app currently shows one
diagnostic screen; the shell, pages and player arrive in later phases. See
`NOTES.md` for the measured spike results and every decision.

## Requirements

- Node 24, npm 11
- Android SDK + an emulator or device (for the Android target)
- No global Expo CLI: use `npx expo`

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
src/app/App.tsx           root component (Phase 1: Shell)
src/engine/               spike runner + Phase 0 screen
core/build.mjs            vendor -> audit -> shim -> bundle
core/shims/               @omss/framework, crypto and globals replacements
core/out/                 generated bundle, manifest, matrices, allowlist
scripts/                  provider matrix harness
reference/                the original app (read-only)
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

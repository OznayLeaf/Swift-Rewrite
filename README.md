<p align="center">
  <img src="./icon.png" alt="Swift" width="96" height="96" />
</p>

<h1 align="center">Swift</h1>

<p align="center">
  A React Native + Expo app for browsing movies and TV shows, with a blurred-artwork
  backdrop, a featured pager, ranked shelves, search, filters and a full detail page.
  Streams are resolved locally by the bundled CinePro core — no backend, no proxy.
</p>

<p align="center">
  <a href="https://github.com/OznayLeaf/Swift-Rewrite">GitHub</a> ·
  <a href="./architecture.md">Architecture</a> ·
  <a href="./NOTES.md">Notes &amp; decisions</a> ·
  <a href="https://github.com/OznayLeaf/Swift-Rewrite/issues">Issues</a> ·
  <a href="https://github.com/OznayLeaf/Swift-Rewrite/releases">Releases</a>
</p>

## Overview

Swift is a personal, mobile-first movie and TV browser. It pulls catalog data from
TMDb, ranks and filters it on-device, and resolves playable stream sources through
the CinePro core that ships inside the app. Everything runs client-side: on Android
as a native app, and on the web as a static PWA.

The visual identity is a near-black canvas with a single blue accent and a blurred
copy of the current artwork behind every page.

## Screenshots

<p align="center">
  <img src="./docs/screenshots/home.png" alt="Home — featured pager and shelves" width="220" />
  <img src="./docs/screenshots/discover.png" alt="Discover — search and filter grid" width="220" />
  <img src="./docs/screenshots/detail.png" alt="Detail — title, artwork and tabs" width="220" />
  <img src="./docs/screenshots/settings.png" alt="Settings — preferences and engine status" width="220" />
</p>

## Features

- Featured hero pager with auto-advance and swipe navigation
- Home shelves: Continue Watching, Saved, Suggested Movies, Suggested TV Shows
- Discover: debounced search with trailing-year rule, five filter groups, ranked
  default view, endless grid with prefetch that paints 50 cards per page (2.5x
  TMDb's 20-title page)
- Detail pages: artwork header, Play/Save, About and Episodes tabs, season chips,
  episode rows with watched state, desktop two-column layout
- Settings: playback quality, audio/captions, recommendation tuning; the
  content maturity filter is Android-only (the web build lists everything)
  tuning, appearance, engine status and hidden Engine Lab
- Local stream resolution via the bundled CinePro core (no backend)
- Installable PWA with a hand-written service worker and an offline shell; the
  Home install button offers iOS instructions, the native Chromium prompt, or the
  latest Android APK from GitHub Releases
- Android and web from one codebase

## Technology stack

- React Native 0.88, Expo SDK 58, a hand-rolled shell (no navigation library)
- TypeScript (strict)
- Zustand for application state
- React Native's `Animated`; no animation or gesture library
- expo-image, expo-font, expo-splash-screen
- Metro bundler; esbuild for the core bundle
- Jest, ESLint, Prettier

## Installation and development

Requirements: Node 24, npm 11, Android SDK (for the Android target).

```bash
npm install
npm run typecheck
npm run lint
npm test
```

Run the app:

```bash
npm start              # Metro dev server
npm run web            # web dev server (http://localhost:8081)
npm run android        # development build on a device/emulator
npm run export:web     # production PWA in dist/web, incl. the service worker
```

Build the portable core (needed only when changing providers):

```bash
npm run core
```

## Releasing

`eas.json` holds the `development`, `preview` and `production` profiles. The
build, signing, versioning and web-export procedure is in
[`docs/release.md`](./docs/release.md); the release-page copy is in
[`store/listing.md`](./store/listing.md) and the privacy policy in
[`docs/privacy.md`](./docs/privacy.md). No signed build is committed: the release
keystore and its passwords live outside git (see [`NOTES.md`](./NOTES.md) §21),
and `.gitignore` excludes every key file.

Which update for which change (architecture §20.6):

- Android, JS/asset/engine-core change only → `eas update --channel production`
  (test on `preview` first); the app applies it on the next launch or via
  Settings → App updates → "Restart to apply".
- Android native change (plugin, SDK/library bump, permission) → bump
  `version`/`versionCode`, build the arm64 release APK, and publish a GitHub
  Release with it; installed apps offer the download + installer in-app.
- Web change → land it and deploy the static export; the PWA shows
  "Update ready — tap to reload" when the new service worker is waiting.
- A change touching both ships both paths in the same sitting; neither waits
  on the other.

CI (`.github/workflows/ci.yml`) runs `npm run format:check`, `tsc --noEmit`,
`expo lint`, `jest --coverage` and `npm run export:web` on every push and
pull request.

## Architecture

See [`architecture.md`](./architecture.md) for the full specification and
[`NOTES.md`](./NOTES.md) for decisions and measurements. The `reference/`
directory holds the original Rust + Slint app as read-only material.

## Project status

Phases 0–7 are implemented (scaffold, engine feasibility, Home, Detail, Discover,
Settings, engine runtime). Phase 8 (player) is in progress: the player plays,
resumes and falls back, with the app's own controls, centred menus, captions,
lock, picture size, speed, Previous, volume, fullscreen and keyboard; it was run
on the Pixel_6 emulator, and what remains is listed in
[`NOTES.md`](./NOTES.md) §17. Phase 9 (installation and PWA) is implemented:
detection, the Home install button, iOS/manual dialogs, the GitHub APK flow,
the manifest/icons/index template, and the hand-written service worker with its
offline shell. The install behaviour is verified in code and on the exported
build; the real-device matrix in architecture §27.8 still needs a release with
an APK asset. Phase 10 (updates) adds EAS OTA for JS/engine changes, the
in-app GitHub APK updater, and the web service-worker reload banner. Since
Phase 9 the provider set also expanded (VidRock on web direct; VidGold and
LookMovie as Android-direct adapters; muxed-TS audio filtering on web) —
see [`NOTES.md`](./NOTES.md) §20 for measurements.

## Contributing

This is a personal project. Issues and suggestions are welcome via
[GitHub Issues](https://github.com/OznayLeaf/Swift-Rewrite/issues).

## License

MIT — see [LICENSE](./LICENSE).
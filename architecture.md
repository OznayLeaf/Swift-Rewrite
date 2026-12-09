# Swift: Architecture Spec (one React Native codebase: Android + Web/PWA, CinePro Core running locally)

> **Audience:** an AI coding agent (Codebuff or any similar CLI agent). This is a complete rewrite brief for an existing, working app (the *reference app*, written in Rust + Slint, with CinePro Core embedded in Node). Rebuild it **from scratch** as a **TypeScript / React Native / Expo** application that ships as:
> 1. a **native Android app** (APK), and
> 2. a **static, responsive web app and installable PWA** (desktop, tablet, Android and iOS browsers, Windows) deployed on Cloudflare Pages,
> from **one primarily shared codebase** (React Native Web), keeping the reference app's **look, behaviour and features**.
>
> **If your context window is small:** read sections 1 to 6 once, then read only the chapter for the phase you are on (section 24 says which). Every chapter is self-contained and states its own constants.
>
> **Working rules**
> 1. Build in the phases in section 24. After every phase run the app on a real Android device **and** in a desktop browser plus a phone-sized browser, and commit. Do not start a phase before the previous one meets its acceptance list.
> 2. Do not ask questions. Decide, then record each decision in `NOTES.md` as `D<n> | decision | why`.
> 3. Verify every package, Expo SDK API, `react-native-video` prop, browser API and `hls.js` option against **current docs** before using it. Do not rely on memory. Where this spec names a prop or API, treat it as the intent; the docs decide the exact spelling.
> 4. Every number in this file (sizes, durations, thresholds, weights, TTLs) was measured or tuned in the reference app. Keep them unless a device test proves one wrong, then record the change.
> 5. Quality bar: strict TypeScript, no `any`, no unhandled promise rejections, no console noise in release, error boundaries around every page, a unit test for every pure function in sections 10 to 12 and 16, and a manual checklist at the end of every phase (section 22). "Rock solid" means: the app never crashes on bad network data, never leaves a spinner forever, never plays two things at once, and tells the user plainly when something is not possible on their platform.
> 6. **Share code by default; split only when a platform forces it.** Platform differences live in small adapters (`*.native.ts` / `*.web.ts`, section 3.1), never in scattered `Platform.OS` checks inside screens.
> 7. **No backend of any kind.** No server, VPS, serverless function, proxy or database owned by the project. The only network peers are TMDb, IMDb's public GraphQL endpoint, the content providers, GitHub (release metadata) and Cloudflare Pages (static files). **Amended 2026-12-08 (16.9):** one optional Node service is allowed for the **web build only**, because a browser cannot set the headers or read the CORS-closed discovery responses some providers require. It is explicit, user-documented, provider-allowlisted, and off when no URL is configured. Android is unchanged and still talks to providers directly.
> 8. **Be honest about platform limits.** Where a requirement cannot be met on a platform (section 16.2 explains the biggest one: browsers versus provider sites), implement the closest reliable behaviour, show the user a clear message, and document the limit in `NOTES.md`. Never hide it, never silently add a proxy. The web gateway in 16.9 is the one explicit exception: it is named in the UI/docs, it only bridges hosts on a measured allowlist, and it never claims a source plays until the player has produced a frame.
> 9. The agent may add small features that clearly fit the product (see 29.3), but must never remove or weaken anything listed here.
> 10. Keep the project small: no unused dependencies, no committed build output, no large assets.
> 11. **The user's TMDb credentials are in section 10.1.** Use them exactly as given.
> 12. Keep the reference app's repository (the zip) in `reference/` as read-only material. Pure logic that this spec says to port (source normalisation, URL quality parsing, playlist parsing, ranking) is copied from there and translated to TypeScript.

---

## 1. Product summary

Swift is a Netflix-style movie and TV app with a minimal, iOS-18-inspired look: near-black canvas, one surface tone, one blue accent, white primary buttons, rounded everything, solid surfaces, and a blurred copy of the current artwork painted behind every page.

- Catalog, posters, backdrops, descriptions, ratings, certifications, seasons and episodes come from **TMDb**.
- Stream links come from **CinePro Core's provider logic running locally** on the device or in the browser (section 16). Nothing is hosted.
- Playback: **Android** uses `react-native-video` (Media3 / ExoPlayer); **web/PWA** uses an HTML5 `<video>` with `hls.js` where the browser needs it. Both sit behind one `PlayerAdapter` and share **one custom controls UI** (sections 17 and 26).
- Core flow: tap a title, tap **Watch**, it plays. Two taps from launch to the exact frame for anything in Continue Watching.
- Navigation: three tabs (Home, Discover, Settings), a full-screen Detail page and a full-screen Player. There is no Watch Later tab: saving a title adds it to the **Your Saved** shelf on Home.

### 1.1 Platforms and what each one is
| Platform | Delivered as | Notes |
|---|---|---|
| Android phones and tablets | Native APK (Expo prebuild + development builds), published on GitHub Releases | Full feature set. Portrait UI, landscape player. Not a WebView. |
| Web, desktop and large screens | Static site on Cloudflare Pages (`https://swift.pages.dev`) | Desktop-class layouts, mouse and keyboard, hover states (section 25). |
| Web on iPhone / iPad (Safari) | Same site, installable via **Add to Home Screen** | No native iOS app. Custom instructions popup (section 27). |
| Windows | Same site, installed as a PWA from Edge/Chrome | Standalone window. |
| Web on Android browsers | Same site | The install button downloads the **latest APK from GitHub Releases** instead of installing the PWA. |

**Capability honesty (read section 16.2 before promising anything):** the web build runs the same provider logic, but browsers cannot set `Referer`/`Origin`/`Cookie` headers and cannot read cross-origin responses unless the target sends CORS headers. Provider sites generally do neither. Consequently the **web build can only use providers (and stream hosts) that are proven to work from a browser**, and Android is the platform with full source coverage. The app says so plainly when a title has no browser-compatible source.

### 1.2 Non-goals
Accounts, cloud sync, downloads, casting, ads, analytics, push notifications, any hosted backend except the optional web gateway in 16.9 (which has no accounts, database or stored media), a native iOS app, Play Store distribution, monetization.

### 1.3 Distribution note
Swift is a **personal, sideloaded** Android APK plus a static website. State that in `README.md`. Stream sources are third-party and the user is responsible for how they use the app. Android updates itself (section 20); the web updates on deploy.

---

## 2. Feature inventory (nothing here may be lost)

Use this as the final acceptance checklist. IDs are referenced from the phases.

*Features apply to Android and the web unless marked (web adaptations in chapters 25 and 26).*

**Shell**
- F01 Three-tab shell: Home, Discover, Settings. Floating pill tab bar with a sliding capsule on the active tab.
- F02 Window-wide blurred artwork backdrop that follows the featured slide on Home and the title's backdrop while Detail is open; the previous backdrop dissolves away over 700 ms.
- F03 Safe-area aware layout (status bar, gesture/nav bar, cutouts), including after rotating back from the player.
- F04 App is portrait-only. The Player forces landscape and returns to portrait on exit.
- F05 System Back: closes the filter sheet, the settings picker, the player menu, the player, or the detail page, in that order; otherwise exits the app.
- F06 Animations switch in Settings collapses every transition to 0 ms.

**Home**
- F10 Large "Swift" title and a round search shortcut (opens Discover with the keyboard up).
- F11 Featured pager: up to 5 slides, swipe, auto-rotate every 7 s of quiet, pager dots, "Watch Now" pill, tap artwork opens Detail.
- F12 Continue Watching shelf (only when something is resumable).
- F13 Your Saved shelf (only when non-empty).
- F14 Suggested Movies and Suggested TV Shows shelves (14 titles each).
- F15 Inline loading text, inline error card with Retry, offline start from cache.
- F16 Watched eye badge on finished titles.

**Discover**
- F20 Title, filter button (with active dot), search field.
- F21 Debounced search (320 ms), Enter searches immediately and hides the keyboard. A trailing four-digit year in the query is a year filter (`snow bride 2013`).
- F22 Filter sheet with five groups (Type, Genre, Year, Rating, Sort), 3-column pill grids, "See more.." / "See less..", Reset, Show results; spring-animated sheet.
- F23 Endless two-column grid, 50 cards per page (2.5x TMDb's 20-title page), auto-loads the next page before the end is reached, also when the page is shorter than the screen.
- F24 Movie/Show chip and star rating on every grid card.
- F25 Empty, loading and error states.

**Detail**
- F30 Full-bleed backdrop header fading into the canvas, Back and Save round buttons.
- F31 Title, meta line (year, rating, runtime), certification chip, overview.
- F32 Play pill and Save pill; Save toggles Your Saved with a toast ("Saved to Watch Later" / "Removed from Watch Later").
- F33 About tab (genres, released date, TMDb rating card) and, for shows, Episodes tab (season chips, episode rows with stills, "Name (number)" labels, watched eye).
- F34 Opens on Episodes for shows and About for films.
- F35 Opens and closes with a lift-and-fade animation.
- F36 Watch on a show plays the first episode of the season on screen; tapping an episode plays it. Next-episode chain is passed to the player.
- F37 Prefetches stream sources as soon as the page opens.

**Player**
- F40 Full-screen landscape player, tap picture to show/hide controls, controls auto-hide.
- F41 Transport: play/pause, skip back/forward (10 s), seek bar with drag preview and one seek on release, time label.
- F42 Lock (ignores touches, hides controls), picture size cycle (fit, crop, stretch).
- F43 Menus as bottom sheets: Subtitles, Quality, Audio. Plus a Next button when a next episode exists.
- F44 Captions drawn by the app: white text with a thin black edge, no plate.
- F45 Source ranking by quality, playability, audio language, codec, latency, with automatic fallback to the next source on failure or stall.
- F46 Exact-position resume; progress saved at most every 5 s plus on pause, close and backgrounding.
- F47 Watched at 90%; Next Episode hand-off and autoplay of the next episode.
- F48 Audio language preference (the pick for this title, then Settings, then the title's original language, then English), device-codec-aware.
- F49 Pauses and releases when the app goes to the background.
- F55 Presses are silent: no system click on any control (Android's `Pressable` plays one by default).

**Settings**
- F50 Content: Block mature content (IMDb Sex & Nudity moderate or higher), Autoplay next episode.
- F51 Playback: video quality cap (Auto, 2160p ... 240p).
- F52 Languages: Audio language and Caption language (72 languages).
- F53 Recommendations: minimum rating, include anime, markets, ranking, genre variety, "Restore default recommendations".
- F54 Appearance: Animations switch.
- F55 System: streaming engine status (Starting / Ready / Restarting / Unavailable) with a Restart action; app update row; footer "Swift · personal build".
- F56 Picker sheet with spring open and critically damped close.

**Updates**
- F70 Over-the-air JS/asset updates through EAS Update, checked on launch, applied on next launch (or immediately on user request), with a visible "Update available / Up to date / Restart to apply" row in Settings.
- F71 Provider hot-update: the portable CinePro core is plain JS inside the app bundle, so an EAS Update ships provider fixes to Android without a new APK (the web updates on deploy).
- F72 Native-update path: when a new APK is required, the app detects it and offers a one-tap download-and-install.

**Data**
- F60 TMDb client with disk + memory cache, TTLs, retry with backoff, in-flight dedupe, offline fallback.
- F61 Ranking engine (Bayesian rating, attention, freshness, markets, trending bonus, genre diversity, anime ban, watched drop, unreleased drop).
- F62 IMDb parents-guide lookup with month-long and 3-day caches.
- F63 JSON stores (settings, saved, watched, progress) with versioned envelopes, atomic debounced writes.
- F64 Image pipeline with sized variants, memory/disk cache, blurred backdrop.

**Web, PWA and multi-platform**
- F80 Responsive layouts for `compact`, `medium`, `expanded`, `large` windows with purpose-designed navigation (tab bar, rail, sidebar), hero, shelves, Discover grid, Detail and Settings (25).
- F81 Mouse and keyboard: hover states, focus rings, roving shelf focus, `/` search, shortcuts, shelf chevrons, anchored popovers (25.5).
- F82 Browser history integration: deep links and Back/Forward (7.6).
- F83 Web player with `<video>` + hls.js/native HLS behind the shared `PlayerAdapter`, same controls and design as Android, plus speed, previous, desktop volume, fullscreen, Media Session, wake lock, keyboard/mouse (26).
- F84 Install button in the Home header next to Search, icon-only: iOS/iPadOS instructions popup, Windows/Chromium native PWA prompt, Android browser downloads the latest stable APK from GitHub Releases without leaving the site, installed-state detection, graceful fallbacks (27).
- F85 Installable PWA: manifest, icons, theme colours, standalone display, hand-written service worker, offline shell, update toast (27, 20.5).
- F86 IndexedDB persistence on web with an in-memory write-through copy, data hygiene caps, honest persistence note (9.3).
- F87 CinePro provider logic running locally on Android and in the browser with capability gating, parallel fan-out, first-source-wins, cancellation, circuit breaker, and the Engine Lab diagnostics screen (16).
- F88 Static deployment on Cloudflare Pages with security headers and SPA fallback; APK releases through GitHub Releases; web and Android release pipelines independent (28).
- F89 Clear, honest messaging when a title has no browser-compatible source (16.2).

*Applicability:* F04 (portrait lock) and F49 (pause on background) are Android behaviours; F42 Lock is touch-only; every other numbered feature applies to Android and web (adapted per 25).


---

## 3. Tech stack

| Concern | Choice |
|---|---|
| Framework | **Expo**, current stable SDK (verify with `npx create-expo-app@latest`; the New Architecture is always on from SDK 55 on, so every native library must support it). **Development builds + prebuild/CNG** for Android (`expo prebuild`, `expo run:android`), **EAS Build or GitHub Actions** for release APKs. Not Expo Go. |
| Web | **React Native Web** through Expo's Metro web bundler, `web.output: "single"` (static SPA), exported with `npx expo export --platform web` to `dist/` |
| Language | TypeScript, `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true` |
| Navigation | **Custom shell, no navigation library.** Three tabs plus two overlays is a small state machine (section 7). Native: `BackHandler`. Web: the same store synced with the History API (7.6). |
| Animation | `react-native-reanimated` (works on web) |
| Gestures | `react-native-gesture-handler` (works on web) |
| Lists | `@shopify/flash-list` for the Discover grid (verify web support; fall back to `FlatList` with `numColumns` on web if needed); shelves use `FlatList` with fixed item size |
| Images | `expo-image` (disk cache on native, browser cache on web, `contentFit="cover"`, `blurRadius`). Verify `blurRadius` on Android and web; fallbacks in 6.5 |
| Video, Android | `react-native-video` v6+ (Media3 / ExoPlayer) |
| Video, web | native `<video>` element rendered through a small RN-web component; **`hls.js`** loaded with a dynamic `import()` only on browsers that need it (never bundled into the Android build) |
| SVG | `react-native-svg` (works on web) |
| Storage, Android | `react-native-mmkv` (synchronous). Fallback: `expo-file-system` atomic JSON |
| Storage, web | **IndexedDB** through a ~80-line in-repo wrapper (no library), with a write-through in-memory copy (9.3) |
| State | `zustand` |
| Safe area | `react-native-safe-area-context` on native; CSS `env(safe-area-inset-*)` on web (25.6) |
| Orientation / system bars | `expo-screen-orientation`, `expo-navigation-bar`, `expo-status-bar` (native only); Fullscreen API / `viewport-fit=cover` on web |
| Keep awake | `expo-keep-awake` on native; Screen Wake Lock API on web |
| Network state | `@react-native-community/netinfo` (works on web) |
| Fonts | **Inter** (SIL OFL), 400/600/700, via `@expo-google-fonts/inter` + `expo-font` (self-hosted by the bundle on web; no Google CDN request) |
| Android OTA | `expo-updates` + **EAS Update** (section 20) |
| Android APK self-update | `expo-file-system`, `expo-intent-launcher`, `expo-application` |
| CinePro runtime | **Portable core** built from CinePro's provider code (section 16): pure TypeScript run by Hermes on Android and by the browser on web. HTTP, crypto and storage come from small platform adapters. |
| Android crypto | A small local Expo module **`modules/swift-crypto`** (Kotlin, `javax.crypto`) that provides the WebCrypto subset the providers use (16.4), **only if** the Phase 0 spike shows a pure-JS polyfill is too slow or incomplete |
| Android codec probe | Local Expo module **`modules/swift-codecs`** (Kotlin, `MediaCodecList`) (17.6) |
| Tests | `jest` + `jest-expo` (logic), **Playwright** (web smoke, responsive screenshots, PWA/install flows), manual device checklists |
| Lint/format | `eslint` (expo preset + `@typescript-eslint/strict`), `prettier` defaults |

Do **not** add: Redux, React Navigation, expo-router, a UI kit, Tailwind/NativeWind, Lottie, a blur library, axios, a date library, Workbox, Sentry or any analytics, `nodejs-mobile-react-native`. The service worker is hand-written (27.7).

**Expo config (`app.config.ts`):** `name: "Swift"`, `slug: "swift"`, `android.package: "cc.swift"`, `orientation: "default"` for the config but the Android activity is pinned portrait at runtime (7.3), `userInterfaceStyle: "dark"`, adaptive icon from supplied artwork, `android.softwareKeyboardLayoutMode: "resize"`, `runtimeVersion: { policy: "fingerprint" }`, EAS Update config (20.2), and a `web` block (27.4). Cleartext traffic stays **off** (there is no loopback server in the primary design).

### 3.1 Platform file convention
Use Metro's platform extensions: `thing.ts` is shared; `thing.native.ts` and `thing.web.ts` override it. A shared `thing.types.ts` declares the interface both implementations must satisfy, and a unit test imports both to catch drift. **Adapters (the only places allowed to differ):** `storage/kv`, `platform/http`, `platform/crypto`, `platform/install`, `platform/orientation`, `platform/wakelock`, `platform/updates`, `player/adapter`, `platform/insets`, `platform/nav-sync`. Everything else (screens, ranking, TMDb client, stores, controls UI, design tokens) is shared.

---

## 4. Repository layout

```
swift/
├── app.config.ts  eas.json  package.json  tsconfig.json  babel.config.js  metro.config.js
├── NOTES.md  README.md  architecture.md
├── reference/                         # the original Rust/Slint repo, read-only (rule 12)
├── assets/                            # icon, adaptive icon, splash, fonts
├── public/                            # web only, copied verbatim into dist/ by the export
│   ├── index.html  manifest.webmanifest  sw.js  _redirects  _headers
│   ├── icons/{icon-192.png,icon-512.png,maskable-512.png,apple-touch-icon-180.png,favicon.ico}
│   └── offline.html
├── core/                              # CinePro portable core build pipeline (section 16)
│   ├── build.mjs                      # vendor pinned CinePro commit -> audit -> shim -> esbuild bundle
│   ├── shims/{omss-framework.ts, node-crypto.ts, polyfills.ts}
│   ├── patches/                       # anchored text patches, each asserting it matched
│   ├── providers.allowlist.json       # which providers ship per platform (from the spike)
│   └── out/                           # generated: swift-core.js + providers.manifest.json (committed)
├── modules/                           # local Expo modules (Android only)
│   ├── swift-codecs/
│   └── swift-crypto/                  # only if required (16.4)
├── plugins/                           # config plugins that must survive prebuild
├── scripts/{make-sw.mjs, provider-matrix.mjs, release-notes.mjs}
├── src/
│   ├── app/{App.tsx, Shell.tsx, nav.ts, nav-sync.{native,web}.ts, boot.ts, ErrorBoundary.tsx}
│   ├── theme/{tokens.ts, layout.ts (breakpoints, useLayout), useMotion.ts, useInputMode.ts}
│   ├── ui/{Backdrop,TabBar,SideNav,PosterCard,Shelf,HeroPager,HeroCard,Pill,RoundButton,Sheet,Popover,PickerRow,Toast,icons,Reveal,InstallButton}.tsx
│   ├── pages/{HomePage,DiscoverPage,SettingsPage,DetailPage}.tsx
│   ├── pages/player/{PlayerPage,Controls,SeekBar,VolumeControl,Captions,PlayerMenus,Shortcuts}.tsx + usePlayerSession.ts
│   ├── player/{adapter.types.ts, adapter.native.tsx, adapter.web.tsx, hls-loader.web.ts, webvtt.ts}
│   ├── data/{models,recommend,mature,languages,cards}.ts + tmdb/{client,requests,mapping,images,defaults}.ts
│   ├── engine/{runtime.ts (loads swift-core), sources.ts, resolve.ts, capability.ts, normalize.ts, lab.tsx}
│   ├── platform/{http,crypto,install,orientation,wakelock,updates,insets}.{types,native,web}.ts
│   ├── install/{detect.ts, state.ts, useInstall.ts, IosInstructions.tsx, apkDownload.ts}
│   ├── updates/{otaUpdates.native.ts, apkUpdater.native.ts, swUpdate.web.ts, useUpdateStatus.ts}
│   ├── storage/{kv.types.ts, kv.native.ts, kv.web.ts, envelope.ts, settings.ts, savedStore.ts, watchedStore.ts, progressStore.ts, parentalCache.ts}
│   ├── config.ts                      # GITHUB_REPO, WEB_ORIGIN, feature flags
│   └── util/{time,lru,gate,pool,log,retry}.ts
└── __tests__/  e2e/
```

---

## 5. High-level design

```
 React UI (pages, ui/)  <-- selectors -->  zustand stores
                                               |
   nav store ------------------------------- tabs, detail, player; History API on web
   settings / saved / watched / progress ---- kv adapter: MMKV (Android) | IndexedDB (web)
   tmdb client ------------------------------ catalog, details, seasons, imdb ids (cache, retry, gates)
   recommend + mature ----------------------- ranking and the IMDb parents-guide filter
   engine runtime (swift-core) -------------- providers run locally -> normalise -> (probe) -> rank
        |__ http adapter: RN fetch (Android, any header) | browser fetch (web, CORS-bound)
   PlayerSession ---------------------------- PlayerAdapter: react-native-video | <video> + hls.js
   install + updates ------------------------ EAS Update + GitHub APK (Android) | SW + PWA install (web)

 No process boundary, no local HTTP server: the whole app is one JS runtime per platform.
```

Rules:
- **Keep the JS thread free.** Network and parsing are async. No synchronous work over ~8 ms.
- **Presentational components take plain props** (view-models from `cards.ts`). Only pages and `usePlayerSession` talk to data modules.
- **Race protection everywhere:** every async load captures a *generation* number (Discover, Detail, Player, Engine resolve) and drops its result if the generation changed. Required.
- **TMDb ids are only unique per kind.** Key everything by `${kind}:${id}`.
- **Fail soft.** A failed filter lookup keeps the title. A failed provider yields no sources, never a crash. A failed page shows an inline message with Retry.
- **Never leave a spinner forever.** Every awaited network operation has a timeout; every loading state has a terminal state with an action.
- **Cancellation is built in:** every engine and TMDb request takes an `AbortSignal`; leaving a screen or opening another title aborts what is no longer needed.
- **No blur in the UI chrome** except the backdrop layer. Surfaces are solid. The only translucency is the tab bar and the settings groups reading the backdrop through them.
- **Visual identity is shared; layout adapts** (section 25). Phone-sized screens (web or Android) must be identical to the reference app. Larger screens get purpose-designed layouts built from the same tokens and components.

---

## 6. Design system

*Dimensions in this chapter are the `compact` (phone) layout, identical on Android and web. Larger windows adapt per chapter 25 using the same tokens and components.*

### 6.1 Tokens (`theme/tokens.ts`)

```ts
export const dark = {
  bg: '#0A0A0C',
  surface: '#16161B',
  surfaceElevated: '#23232B',
  separator: '#26262E',
  textPrimary: '#FFFFFF',
  textSecondary: '#9C9CA6',
  accent: '#0A84FF',
  star: '#FFC83D',
};
// The app ships dark only. Keep the light palette in the file for parity with the original tokens
// (bg #FFFFFF, surface #F2F2F7, surfaceElevated #FFFFFF, separator #E3E3E8, textPrimary #0A0A0C,
// textSecondary #6C6C74) but do not expose a theme switch.

export const radius = { card: 16, hero: 24, sheet: 26, button: 999, pill: 999 };
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32 };
export const font = { largeTitle: 34, title: 22, section: 20, body: 16, caption: 13, micro: 11 };
export const weight = { bold: '700', semibold: '600', regular: '400' } as const;
export const size = { pillHeight: 48, control: 46 };           // every primary pill is 48, every round control beside a title is 46
export const motion = (on: boolean) => ({ fast: on ? 160 : 0, slow: on ? 260 : 0, hero: on ? 420 : 0 });
export const scrim = {
  backdrop: ['#0A0A0CAB', '#0A0A0CEE', '#0A0A0CFA'],           // stops 0%, 58%, 100%
  hero: ['#0A0A0C00', '#0A0A0C99', '#0A0A0C'],                  // stops 6%, 46%, 82%
  tabFade: ['#0A0A0C00', '#0A0A0CD9', '#0A0A0CF7'],             // stops 0%, 58%, 100%
};
```

`useMotion()` returns `motion(settings.animations)`. **Every** animation duration in the app comes from it; when Animations is off, durations are 0 and springs jump to their target.

Typography: Inter. Large titles 34/700. Section headings 20/700. Card title 13/600 (shelf) or 14/600 (grid). Caption 13/400. Micro 11/400. Section labels in Settings: 11, 600, letter-spacing 1.4, uppercase, `textSecondary`.

### 6.2 Safe areas
Use `useSafeAreaInsets()`; expose `safeTop`, `safeBottom`, `safeLeft`, `safeRight`. In landscape (player) the insets change: read them live; do not cache portrait values. After leaving the player, re-read insets on the next frame **and again after 300 ms** (the original had a bug where the status bar inset read as 0 for the first frames after rotating back; the title ended up under the status bar). Keep a `useSettledInsets()` hook that re-publishes for ~600 ms after any orientation change.

### 6.3 Icons (`ui/icons.tsx`)
All icons are `react-native-svg` paths on a 24x24 viewBox, stroke-based unless noted. Use these exact path strings:

| Icon | Path data | Notes |
|---|---|---|
| Home | `M3 10.6 L12 3.2 L21 10.6 L21 21 L14.6 21 L14.6 14.4 L9.4 14.4 L9.4 21 L3 21 Z` | tab, 23px; fill white when active |
| Search | `M10.6 3 a7.6 7.6 0 1 0 0 15.2 a7.6 7.6 0 1 0 0 -15.2 Z M16.4 16.4 L21 21` | tab + round buttons |
| Settings | `M12 9 a3 3 0 1 0 0 6 a3 3 0 1 0 0 -6 Z M12 3 v2.5 M12 18.5 v2.5 M3 12 h2.5 M18.5 12 h2.5 M5.6 5.6 l1.8 1.8 M16.6 16.6 l1.8 1.8 M18.4 5.6 l-1.8 1.8 M7.4 16.6 l-1.8 1.8` | tab |
| Back chevron | `M15 4 L7 12 L15 20` | detail and player back |
| Close X | `M7 7 L17 17 M17 7 L7 17` | sheets |
| Star (filled) | `M12 2.5 L14.9 9 L22 9.8 L16.7 14.5 L18.2 21.5 L12 18 L5.8 21.5 L7.3 14.5 L2 9.8 L9.1 9 Z` | fill `star` (#FFC83D) |
| Eye (filled) | `M12 5 C16.4 5 20.3 8 22 12 C20.3 16 16.4 19 12 19 C7.6 19 3.7 16 2 12 C3.7 8 7.6 5 12 5 Z M12 8.6 a3.4 3.4 0 1 0 0 6.8 a3.4 3.4 0 1 0 0 -6.8 Z` | yellow watched badge, evenodd fill |
| Play triangle | `M 0 0 L 14 8 L 0 16 Z` on a 14x16 viewBox | filled, nudge 1px right |

Not given in the original source as one string (draw them yourself, 24x24, stroke 1.7-1.9, round caps): bookmark (Save), skip back 10 / skip forward 10 (open ring with a head pointing into the gap: back has the gap at top-left and travels counter-clockwise, forward is the mirror image), lock/unlock, picture size (fit = plain square, crop = one diagonal opened at both ends, stretch = the same idea horizontally), subtitles bubble, audio waves, quality sliders, next-episode. Spinner: a 3/4 arc rotating at 900 ms per turn (a reanimated loop; respect the Animations switch by rendering a static arc when off).

Play and pause in the player are drawn as shapes (triangle, two bars), never glyphs or emoji.

### 6.4 Core components (exact geometry)

**Reveal** (wrapper for cards). On mount: opacity 0 to 1 and translateY 8 to 0 over `motion.slow`, ease-out, **once**. Never re-trigger on re-render, scroll or data refresh (the original repainted at 60 fps forever because it re-armed its animation; do not repeat that).

**ShelfCard**: 132 w x 246 h. Artwork 132 x 196 (2:3), radius 16, background `surface`, `contentFit=cover`. Eye badge (26) top-right with 8 inset when watched. Below: 8 gap, title (13/600, 1 line, ellipsis), 8 gap, row 14 high: star (11) + rating text (11, `textSecondary`). When the rating is empty, show `meta` instead of the star line (Continue Watching cards use `meta` such as `S1E2 · 12 min left`). Pressed state: opacity 0.7.

**GridCard**: width from the grid; height = width x 1.5 + 58. Artwork 2:3, radius 16. Eye badge 28. Title 14/600 one line. Row 18 high: star 12 + rating (11), spacer, chip 52 x 18, radius 6, `surface`, text 10/600 `textSecondary` ("Movie" / "Show"). Pressed 0.7.

**Shelf**: heading row (padding-left safeLeft+16, 20/700), then a horizontal list height 246. Content: left padding safeLeft+16, card spacing 12, right padding safeRight+16. **Gesture rule:** a gesture moves the shelf or the page, never both. React Native's native scroll views already own their axis, so use plain nested `ScrollView`/`FlatList` with `nestedScrollEnabled` and verify on device that a diagonal swipe does not move both. If it does, set `directionalLockEnabled` and lock the parent's `scrollEnabled` while the shelf is dragging (`onScrollBeginDrag` / `onMomentumScrollEnd`).

**Pill (primary)**: height 48, radius 999, white background `#FFFFFF`, pressed `#D9D9DE`, label 15/600 black with an optional 12px leading glyph and 8 gap. Secondary pill: `surface` background, pressed `surfaceElevated`, white label.

**RoundButton** (46): radius 23, `surface`, pressed `surfaceElevated`, white 20px glyph centered. A filter-active dot (8 px, `accent`) sits top-right.

**TabBar**: floating pill, **solid-ish** `#141419F2`, radius 31, height 62, 1px border `#FFFFFF24`, shadow (black 40%, blur 24, offset y 8). Left/right margin = safe inset + 16. Bottom offset = `safeBottom + 20`. Inside, 6 px horizontal padding, three equal slots. A capsule `#FFFFFF14` (height 62-8, radius half) at x = `6 + current * slot` slides with `motion.slow` ease-in-out. Each item: icon 23 px at y=11 (10.5 when active), label 10 px at y=38 (600 when active). Active color `#FFFFFF` (icon filled white, stroke 1.9), inactive `textSecondary` (stroke 1.7). Behind the bar, a 132+safeBottom high gradient (`scrim.tabFade`) that does not intercept touches (`pointerEvents="none"`). The tab bar and gradient are **not rendered** while Detail or Player is open.

**Toast**: 48 high pill, 50% opacity black, centered near the top of the detail content; visible 3 s, fade 0.4 s, then removed. Setting the same message twice must restart the clock (clear then set, or key by a counter).

**Sheet** (shared): a bottom sheet driven by a **damped spring**. Open: stiffness 270, damping 21 (about 0.64 damping ratio, small overshoot). Close: **critically damped**, no bounce, slides fully past the bottom edge. The sheet outlives its "open" flag so the close animates instead of cutting. Background `#0F0F13` style transparent black, 1 px hairline, radius 26 on top corners, header (title 17/700, X button 30) and a clipped scrolling list. Contents stop `82 + safeBottom` above the bottom (tab-bar clearance) on tab pages; the player's sheets use `safeBottom` only. The scrim above it dims the page and a tap on the scrim closes it. The sheet must **swallow touches** on its own padding and gaps so nothing behind it opens.

**PickerRow**: height 44 (Settings uses 50), radius 12, label 13 (Settings uses 16), selected label `accent` 600, pressed background `surfaceElevated`.

### 6.5 Backdrop layer (`ui/Backdrop.tsx`)
Rendered once in `Shell`, behind everything, hidden while the player is open.
1. `bg` solid.
2. Current artwork, `cover`, blurred.
3. Previous artwork on top at opacity 1 that animates to 0 over **700 ms** (ease-in-out) whenever the artwork changes. The new artwork is already opaque beneath, so slides dissolve into each other's palette instead of cutting. Reset the old layer instantly (0 ms) before starting each dissolve.
4. A full-size gradient scrim (`scrim.backdrop`).

Blur: use `expo-image` `blurRadius` (about 40 on a w300 backdrop) if it renders correctly on Android. Fallback: render the w300 image at 1/8 scale and scale it up with `resizeMode="cover"` plus a second low-opacity copy (looks soft enough under the page scrim). Record the choice in `NOTES.md`. Never decode a full-size backdrop just to blur it.

Backdrop source: on Home it is the visible hero slide's backdrop; when the slide's artwork has not landed yet, keep the previous one. While Detail is open it is that title's backdrop. Discover and Settings keep whatever was last shown.

### 6.6 Hero (`HeroPager` + `HeroCard`)
- Height 384. Slide width = `screenWidth - safeLeft - safeRight - 32`, gap 12, first slide at left padding 16.
- Strip position is driven by a shared value `shift = -index * (slide + 12)`, animated 320 ms ease-in-out. A swipe is simply `index +/- 1` (wrapping), the same animation each time. **Nothing follows the finger and nothing glides on its own.** Implement with a `Gesture.Pan()` on each card: if `|dx| > 12` at release, step by `dx < 0 ? +1 : -1`; a tap (`|dx| < 16`) opens Detail. The Watch Now pill sits above the gesture area and keeps its own tap.
- Each card: radius 24, `surface` background, clipped. Backdrop image opacity `0.35 + 0.65 * fade`. Gradient scrim `scrim.hero`. Text block anchored bottom, padding 16, gap 8, opacity = `fade`:
  `FEATURED` (10/600, letter-spacing 1.4, `textSecondary`), title (26/700, 1 line), meta (13/600 `textSecondary`, hidden when empty), overview (13, `textSecondary`, 2 lines), 2 px spacer, the **Watch Now** pill (148 x 48, black play triangle 12 px + "Watch Now" 15/600).
- `fade` runs 0 to 1 over `motion.hero` (420 ms) once per slide change (reset to 0 when the slide's data changes, then animate).
- Pager dots (only when more than one slide): bottom 22, right aligned inside the card with 16 padding, gap 6; dot height 6; active width 16 and `#FFFFFF`, inactive width 6 and `#6A6A73`, width animates `motion.fast`.
- **Auto-advance:** a 1 s ticker with a `quiet` counter starting at 7. Each tick: if `quiet > 0` decrement, else advance one slide. Any swipe (and any manual change) sets `quiet = 7`. Runs only while Home is the visible tab and there is more than one slide. Pause when the app is backgrounded.
- Home reports the visible slide index upward (`onIndexChange`) so the backdrop follows it, including when a slide's artwork arrives after the carousel has already moved on.

---

## 7. Navigation, shell and system behaviour

### 7.1 Navigation store (`app/nav.ts`, zustand)
```ts
type Tab = 'home' | 'discover' | 'settings';
interface NavState {
  tab: Tab;
  detail: { kind: MediaKind; id: number; startTab?: 'about' | 'episodes'; from?: 'continue' } | null;
  player: PlayerTarget | null;      // null = closed
  setTab(t: Tab): void;
  openDetail(d: NonNullable<NavState['detail']>): void;
  closeDetail(): void;              // unmounts in the same frame Back runs
  openPlayer(t: PlayerTarget, startMs?: number): void;
  closePlayer(): void;
  handleBack(): boolean;            // returns true when it consumed the event
}
```
`handleBack()` order: open **player menu** (player-local) → **player** → **filter sheet** / **settings picker** (page-local sheets register a closer in a small stack) → **detail** → otherwise return `false` and let the system exit the app. Register one `BackHandler` listener in `Shell`.

Opening a title from Continue Watching goes **straight to the player** at the saved position and remembers `from: 'continue'`; leaving the player then returns to that title's Detail page (original behaviour D54). Opening the player from Detail keeps Detail mounted underneath but **not rendered** (Detail is opaque and the player is full-screen).

### 7.2 Shell layering (`app/Shell.tsx`)
Bottom to top: `Backdrop` → active tab page → tab-bar fade gradient → `TabBar` → `DetailPage` → `PlayerPage`. Tabs are **mounted lazily and kept mounted** after first visit (so Home keeps its scroll position and Discover keeps its query, filters and loaded pages); hidden tabs get `display: 'none'` and their timers are paused (`isFocused` prop). The hero ticker, auto-load timers and fade-ins read `isFocused`.

### 7.3 Orientation, system bars, keep-awake (Android; web equivalents in 26.2)
- App default: portrait (manifest + `expo-screen-orientation` `lockAsync(PORTRAIT_UP)` on boot).
- Entering the player: `lockAsync(LANDSCAPE)` (sensor landscape), hide status and navigation bars (immersive, sticky). Leaving: `lockAsync(PORTRAIT_UP)` explicitly (never `UNLOCK`, which would re-enable sensor rotation), restore bars, then re-read safe-area insets (6.2).
- The lock button inside the player pins the current landscape side (no rotation) and also swallows all touches except the lock button itself.
- `expo-keep-awake` is active only while the player is open **and** playing.
- The activity must handle config changes without recreating (Expo default `configChanges`); verify that rotating into the player does not remount the React tree. Playback and the Discover state must survive it.

### 7.4 Error boundary
`ErrorBoundary` wraps each page and the player. On a render error it shows a centered card on the canvas: message "Something went wrong" (16/600), a "Try again" secondary pill, and logs the error. A crash in one page never takes down the shell. Unhandled promise rejections are caught in `boot.ts` (`ErrorUtils.setGlobalHandler` + a rejection tracker in dev) and logged only.

### 7.5 Boot sequence (`app/boot.ts`)
1. Load fonts, hydrate MMKV stores (synchronous), build `settings`.
2. Render `Shell` immediately (no splash hold beyond fonts).
3. In parallel, without blocking UI: load the portable CinePro core (16.3, 16.4), check for an OTA update (20.2), kick off Home loading (13), warm the TMDb memory cache from disk.
4. Never run a stream scrape at launch. Sources are prefetched only for: the hero title once Home paints, the title on an open Detail page, and the first Continue Watching entry (16.7).

### 7.6 Web navigation: URLs and the browser's Back button (`app/nav-sync.web.ts`)
The nav store (7.1) is the single source of truth; on the web a small adapter mirrors it into the **History API** (no router library). Routes (SPA, Cloudflare serves `index.html` for every path):
`/` Home · `/discover` (optional `?q=<text>`) · `/settings` · `/movie/<id>` and `/tv/<id>` (Detail; `?tab=episodes&s=<n>` optional) · `/watch/movie/<id>` · `/watch/tv/<id>/<season>/<episode>` (Player).
- State change → `history.pushState` (tabs `replaceState` so switching tabs does not stack entries; opening Detail and Player **push**). Browser Back/Forward (`popstate`) → map the URL to nav state and run the same closing animations; an unknown URL → Home.
- Loading a deep link (`/movie/550`) opens Home underneath and then Detail, so closing Detail has somewhere to land. A deep link to `/watch/...` opens the Player at the saved position when there is one, else 0 (it still needs a user gesture to start audio, 26.2).
- The system Back handler order (7.1) applies to the *in-page* closers (sheets, menus); everything else goes through `history.back()`.
- Native keeps `BackHandler` and ignores URLs. Set `document.title` per page (`Swift`, `Swift · <title>`).

---

## 8. Data models (`data/models.ts`)

```ts
export type MediaKind = 'movie' | 'tv';
export const kindCode = (k: MediaKind) => (k === 'movie' ? 0 : 1);
export const key = (k: MediaKind, id: number) => `${k}:${id}`;

export interface Title {
  id: number; kind: MediaKind; name: string; year: number | null; overview: string;
  posterPath: string | null; backdropPath: string | null;
  rating: number;                 // TMDb vote_average, 0 when none
  genreIds: number[]; popularity: number; voteCount: number;
  originalLanguage: string;       // ISO code
  certification: string | null;   // only filled by the detail call
  releaseDate: string | null;     // ISO YYYY-MM-DD
}
export const isReleased = (t: Title, today: string) =>
  !t.releaseDate || t.releaseDate.length < 10 ? true : t.releaseDate.slice(0, 10) <= today;
export const metaLine = (t: Title) =>
  [t.year ? String(t.year) : null, t.rating > 0 ? t.rating.toFixed(1) : null].filter(Boolean).join(' \u00B7 '); // "2006 · 7.9"

export interface Detail {
  title: Title; runtimeMinutes: number | null; genres: string[]; released: string | null; // ISO
  certification: string | null; seasons: { number: number; name: string; episodeCount: number }[]; // TV only
  imdbId: string | null;
}
export interface Episode { number: number; name: string; stillPath: string | null; runtimeMinutes: number | null; airDate: string | null; overview: string; }

// ---- card view-models (what presentational components receive) ----
export interface PosterVM { key: string; id: number; kind: 0 | 1; title: string; meta: string; rating: string; tag: 'Movie' | 'Show'; watched: boolean; posterUri: string | null; }
export interface HeroVM  { id: number; kind: 0 | 1; title: string; meta: string; overview: string; backdropUri: string | null; blurUri: string | null; }

// ---- engine (portable core output, sections 16.4 and 16.5) ----
export interface StreamSource {
  url: string; quality: string; type: 'hls' | 'mp4' | 'mkv' | 'dash' | string;
  streamable: boolean; audio: string[]; label: string; codec: 'avc' | 'hevc' | 'av1' | '';
  heights: number[]; audioCodecs: string[]; headers: Record<string, string>;
  webPlayable: boolean;       // no required Referer/Origin/Cookie, https, hls|mp4 (16.5)
  provider: string;           // provider id (diagnostics, quality-menu labels)
}
export interface SubtitleTrack { url: string; language: string; label: string; }
export interface ResolvedMedia { sources: StreamSource[]; subtitles: SubtitleTrack[]; originalLanguage: string; }
```

Card text rules (`cards.ts`): shelf card `meta` = `metaLine`; rating string = `rating.toFixed(1)` or `''`; chip `tag` = `Movie`/`Show`; Continue Watching `meta` = `S1E2 · 41 min left` for TV, `41 min left` for a film (remaining minutes, minimum 1, from `durationMs - positionMs`).

---

## 9. Storage (`storage/`)

Everything lives in MMKV (instance id `swift`), JSON strings, **versioned envelopes**. Reads are synchronous and tolerant: a malformed or newer-version file never crashes the app, it is parsed through `unknown` and whatever matches the current shape is kept.

```ts
interface Envelope<T> { version: number; items: T[] }
```

| Key | Shape | Rules |
|---|---|---|
| `settings` | `Settings` (below), `version: 2` | read once, kept in a zustand store, written on every change (debounced 200 ms) |
| `watch_later` | `Envelope<SavedEntry>` | newest first, `add` returns false when present |
| `watched` | `Envelope<WatchedEntry>` | `contains(kind,id,season?,episode?)` exact play; `hasTitle(kind,id)` any finished episode |
| `progress` | `Envelope<ProgressEntry>` | one entry per title; TV replaces the previous episode; newest first; `save` moves to front |
| `parental` | `{ version:1, items: Record<imdbId, 0..3>, unrated: Record<imdbId, unixSeconds> }` | see 12 |
| `tmdb:<fnv1a(requestKey)>` | `{ at: number, body: string }` | catalog cache, capped at 600 entries (oldest evicted); see 10.4 |
| `imdbid:<kind>:<id>` | `{ at, imdbId }` | 30 days |

**Write discipline** (`envelope.ts`): in-memory copy is the source of truth; a mutation returns `[result, changed]`; a no-op writes nothing; writes are **debounced 400 ms** and flushed immediately on `AppState` change to `background` and on explicit `flush()`. MMKV writes are atomic.

```ts
export interface Settings {
  version: 2;
  blockMature: boolean;            // default true
  audioLanguage: string;           // '' = Auto (stream default)
  captionLanguage: string;         // '' = Off
  autoplay: boolean;               // default true
  animations: boolean;             // default true
  defaultQuality: number;          // 0 = Auto, else 2160|1440|1080|720|480|360|240
  recommendation: {
    minRating: 6.5 | 7 | 7.5 | 8;               // default 7.0
    includeAnime: boolean;                       // default false
    market: 'us_uk' | 'us' | 'uk' | 'uk_us';     // default 'us_uk'
    ranking: 'balanced' | 'popular' | 'fresh';   // default 'balanced'
    variety: 'balanced' | 'off' | 'strict';      // default 'balanced' (up to 2 per genre)
  };
}
export interface SavedEntry    { id: number; kind: MediaKind; name: string; year: number | null; posterPath: string | null; rating: number; addedAt: number }
export interface WatchedEntry  { id: number; kind: MediaKind; name: string; posterPath: string | null; season?: number; episode?: number; watchedAt: number }
export interface ProgressEntry { id: number; kind: MediaKind; name: string; posterPath: string | null; season?: number; episode?: number; episodeName?: string; positionMs: number; durationMs: number; updatedAt: number }
```
`blockMature` default is `true` on Android and `false` on the web, which has no filter (12); a stored value is kept on Android. Unix timestamps are seconds.

### 9.3 Platform adapters for the stores (`storage/kv.*`)
All stores talk to one synchronous interface so the rest of the app is identical everywhere:
```ts
interface KV { getString(key: string): string | undefined; set(key: string, value: string): void; delete(key: string): void; keys(prefix?: string): string[]; flush(): Promise<void>; ready: Promise<void> }
```
- **Android (`kv.native.ts`):** MMKV instance `swift`.
- **Web (`kv.web.ts`):** **IndexedDB** database `swift`, object store `kv` (`key` → `{ value, at }`). Because IndexedDB is asynchronous, the wrapper keeps a **write-through in-memory `Map`**: `boot()` awaits `kv.ready` (opens the DB and loads every record into the map, a few milliseconds for these small stores) **before first render**, `set/delete` update the map synchronously and queue a batched IndexedDB transaction (debounced 300 ms, flushed on `visibilitychange: hidden`, `pagehide` and `flush()`). Cross-tab consistency: a `BroadcastChannel('swift-kv')` publishes changed keys and other tabs reload them. Failure handling: if IndexedDB is unavailable or quota-limited (private modes, old Safari), fall back to the in-memory map for the session and show nothing; never crash. Call `navigator.storage.persist()` once after the first save (a request, not a promise) and read `navigator.storage.estimate()` for diagnostics.
- **Do not store large bodies on the web:** the TMDb disk cache (10.4) is capped at **200 entries and ~5 MB** there (600 entries on Android). `localStorage` is not used for app data (only a tiny `sessionStorage` cache for the GitHub release lookup).
- **Data hygiene (all platforms):** `progress` keeps at most **100** entries (oldest dropped), finished entries are deleted from `progress` the moment they are marked watched (17.9), `watched` keeps at most **2,000** entries (oldest dropped), `watch_later` has no cap, parental cache entries expire as specified. Store only ids, positions, durations, completion and preferences (the models in 9.1).
- **Honest persistence note (show in Settings > System on the web):** "Your watch progress and preferences are stored on this device only. Clearing site data or browser storage removes them." Safari may evict site data for sites unused for about a week unless the site is installed to the Home Screen; the PWA install instructions mention it (27.2). Do not promise permanence anywhere.

---

## 10. TMDb client (`data/tmdb/`)

### 10.1 Credentials (use exactly these)
```ts
// data/tmdb/defaults.ts
// v4 read access token: sent as `Authorization: Bearer <token>` on every TMDb request.
export const TMDB_READ_TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiIwZGI2ZmViZjUzN2FkYWMyZDU5MGUwNzU3ZmNkZmI4OSIsIm5iZiI6MTc3MDExOTI1Ny43MTgwMDAyLCJzdWIiOiI2OTgxZTA1OTliODY1MWNmMDhlOTFhN2QiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.wM0R2hPneEqdEc8gLkwE2-MqlMVVXwR6-Zpw81Ol65I';
// v3 API key: the embedded CinePro engine calls the v3 endpoints with ?api_key=, so it is handed this value.
export const TMDB_V3_KEY = '0db6febf537adac2d590e0757fcdfb89';
```
- The app uses the **bearer token** for every request. The engine gets the **v3 key** through its start config (16.4). They belong to the same TMDb account (the token's `aud` claim is the v3 key).
- Keep both in `defaults.ts` only. Allow an optional override from `app.config.ts` `extra.tmdbToken` / `extra.tmdbV3Key` so the user can swap keys without editing source. Never print either value in logs.
- The keys are readable inside the APK; that is accepted for this personal build.

### 10.2 Constants
```ts
export const API_BASE = 'https://api.themoviedb.org/3';
export const IMAGE_BASE = 'https://image.tmdb.org/t/p';
export const POSTER_SIZE = 'w342';      // card artwork
export const BACKDROP_SIZE = 'w780';    // detail header, hero
export const BLUR_SIZE = 'w300';        // tiny backdrop for the page blur
export const STILL_SIZE = 'w300';       // episode stills
export const LIST_TTL_MS = 30 * 60_000;
export const DETAIL_TTL_MS = 24 * 3_600_000;
export const EXTERNAL_TTL_MS = 30 * 24 * 3_600_000;   // imdb ids
export const MEMORY_BODIES = 96;
export const CACHE_ENTRIES = 600;
export const REQUEST_TIMEOUT_MS = 12_000;
```
Every request sends `language=en-US`. `imageUrl(size, path)` = `${IMAGE_BASE}/${size}${path}`.

### 10.3 Requests (`requests.ts`)
A `ListRequest` is `{ kind, path, params }`; its **cache key** is `path` + sorted `key=value` pairs (parameter order must not matter) + page. Builders:

| Builder | Path | Params |
|---|---|---|
| `marketParams(kind, region, minVotes, minRating)` (shared) | n/a | `region=<US\|GB>`, release ceiling (`primary_release_date.lte` for movies, `first_air_date.lte` for tv) = today, `vote_average.gte=<minRating, one decimal>`, `vote_count.gte=<minVotes>` |
| `regionalPopular(kind, region, minRating)` | `discover/{movie\|tv}` | `marketParams(..., 150, ...)` + `sort_by=popularity.desc` |
| `trending(kind)` | `trending/{movie\|tv}/week` | none (no region or rating parameter exists; the ranker applies the floor) |
| `topRated(kind, region, minRating)` | `discover/{kind}` | `marketParams(..., 300, ...)` + `sort_by=vote_average.desc` (needs 300 votes because a 9.4 from forty votes would head it) |
| `heroRequest(kind, region, minRating)` | `discover/{kind}` | regional popular + `certification_country=US` + `certification.lte=PG-13` (movie) / `TV-14` (tv): **the featured banner never headlines adult material, whatever the mature filter says** |
| `discoverRequest(kind, params)` | `discover/{kind}` | see section 14 |
| `search` | `search/multi` | `query=<text>` |
| `detail(id, kind)` | `{kind}/{id}` | `append_to_response=release_dates` (movie) or `content_ratings` (tv) |
| `season(tvId, n)` | `tv/{id}/season/{n}` | none |
| `externalIds(id, kind)` | `{kind}/{id}/external_ids` | none |

`MIN_VOTES = 150` (a rating is only worth averaging with a real audience). Markets map to TMDb regions: `us` = `US`, `uk` = `GB`. `market` settings: `us_uk` → `['US','GB']`, `us` → `['US']`, `uk` → `['GB']`, `uk_us` → `['GB','US']`. The first market gets the home-market bonus in ranking (11).

### 10.4 Fetch pipeline (`client.ts`)
`getBody(key, ttl, fetcher)`:
1. **Memory** (`Map` LRU, 96 bodies, each remembered with the age of its source, never the read time): hit if age < ttl.
2. **Disk** (MMKV `tmdb:<fnv1a(key)>`): hit if age < ttl; remember in memory with its real age.
3. **Network** with an **in-flight gate per key** (callers racing for the same key share one request): `fetch` with `Authorization: Bearer`, `Accept: application/json`, 12 s timeout via `AbortController`, **2 retries** on 429/5xx/network error with backoff 400 ms then 1 s (honour `Retry-After` for 429).
4. **Offline fallback:** if the network fails and any body exists (however old), return it, keeping its true age so it never passes for fresh and never blocks the next attempt.
5. Evict disk beyond 600 entries (oldest `at` first).
Errors map to user messages: network → "Can't reach TMDb. Check your connection." ; 401/403 → "TMDb rejected the request." ; 429 → "TMDb is busy. Try again in a moment." ; other → "Something went wrong loading this page."

`page(request, page)` → `{ titles: Title[], totalPages }`. **Drop items without a poster and items whose date string is present but invalid** (tests: `{id:4, release_date:""}` is kept as "unknown date", items with no `poster_path` are dropped).

### 10.5 Mapping and detail parsing (`mapping.ts`)
- `name` = `title` (movie) or `name` (tv); `year` from `release_date` / `first_air_date` (first 4 digits); `releaseDate` is that ISO string.
- **Certification:** movies: US theatrical release first (type 3), then any US entry, then any country with a non-empty certification; TV: US content rating, then any country. Unknown stays `null`.
- Detail: `runtimeMinutes` = `runtime` (movie) or first of `episode_run_time` (tv); `genres` names joined with `, ` for display; `seasons` from `seasons[]` (keep `season_number`, including specials at 0, which sort first); `released` ISO date shown as `31 Jul 2026` via a 12-entry month table (unparseable → `''`, the UI shows an em dash).
- Season episodes: `{ number: episode_number, name, stillPath: still_path, runtime, airDate, overview }`, skipping entries with no number.
- Episode row label: **`Name (number)`** (e.g. `Pilot (1)`); a nameless episode is `Episode N` (original D124). Only the row label changes; the player and resume logic carry the bare name.

### 10.6 Web notes
- `api.themoviedb.org` and `image.tmdb.org` are browser-callable (CORS-enabled); the `Authorization: Bearer` header triggers a preflight, which TMDb answers. Verify in Phase 6 and record. If a deployment ever shows a CORS failure, the app shows the normal "Can't reach TMDb" error; no proxy is added.
- **The bearer token and v3 key are public in a website bundle.** This is accepted for this build because the user asked for it, but say so in `README.md`: anyone can read them from the shipped JavaScript and spend your TMDb rate limit. Recommend (not require) creating a separate, revocable TMDb key for the web deployment via `extra.tmdbToken` (the config override already exists) and rotating it if abused.
- Images: use the same sizes; add `loading="lazy"`/`decoding="async"` through `expo-image` defaults on web; `srcset` is not needed (sizes are explicit per layout, 25.4).

---

## 11. Recommendation engine (`data/recommend.ts`)

Pure, deterministic, synchronous, unit-tested. The same candidates always rank the same way (ties break on id), so paging never reshuffles the screen.

```ts
export const VOTE_PRIOR = 250;          // votes at which a title's own average counts as much as the catalogue mean
export const MEAN_RATING = 6.8;
export const GENRE_CAP = 2;
export const HOME_MARKET_BONUS = 0.02;  // edge for the leading market (worth < half a rating point)
export const TRENDING_BONUS = 0.03;
export const ANIMATION_GENRE = 16;
export type Weights = { quality: number; attention: number; freshness: number }; // each set sums to 1
export const BALANCED: Weights = { quality: 0.52, attention: 0.40, freshness: 0.08 };
export const POPULAR:  Weights = { quality: 0.45, attention: 0.50, freshness: 0.05 };
export const FRESH:    Weights = { quality: 0.50, attention: 0.18, freshness: 0.32 };

export interface RankConfig { minRating: number; allowAnime: boolean; weights: Weights; genreCap: number; markets: string[] }
export const configFrom = (s: Settings['recommendation']): RankConfig => ({
  minRating: Math.min(8, Math.max(6.5, s.minRating)),            // a hand-edited file cannot leave the offered range
  allowAnime: s.includeAnime,
  weights: s.ranking === 'popular' ? POPULAR : s.ranking === 'fresh' ? FRESH : BALANCED,
  genreCap: s.variety === 'off' ? 0 : s.variety === 'strict' ? 1 : GENRE_CAP,
  markets: s.market === 'us' ? ['US'] : s.market === 'uk' ? ['GB'] : s.market === 'uk_us' ? ['GB', 'US'] : ['US', 'GB'],
});

export const isAnime = (t: Title) => t.genreIds.includes(ANIMATION_GENRE) && ['ja', 'zh', 'ko'].includes(t.originalLanguage);

export function score(t: Title, w: Weights, referenceYear: number): number {
  const votes = t.voteCount;
  const bayes = (votes / (votes + VOTE_PRIOR)) * t.rating + (VOTE_PRIOR / (votes + VOTE_PRIOR)) * MEAN_RATING;
  const quality = clamp01(bayes / 10);
  const age = Math.max(0, referenceYear - (t.year ?? 1990));
  const fresh = Math.exp(-age / 16);                              // three years old is fresh, thirty is not
  const attention = clamp01(Math.log(Math.max(0, t.popularity) + 1) / 9);   // log-scaled
  return quality * w.quality + attention * w.attention + fresh * w.freshness;
}

/** feeds: candidate lists, each with its own bonus. Earlier feeds win duplicates. */
export function rankFeeds(feeds: Array<{ titles: Title[]; bonus: number }>, limit: number, cfg: RankConfig,
                          ctx: { today: string; watched: WatchedStore; year: number }): Title[] {
  const seen = new Set<string>(); const scored: Array<{ s: number; t: Title }> = [];
  for (const { titles, bonus } of feeds) for (const t of titles) {
    const k = key(t.kind, t.id); if (seen.has(k)) continue; seen.add(k);
    if (!isReleased(t, ctx.today)) continue;                      // nothing unreleased ever reaches a page
    if (t.rating < cfg.minRating) continue;                       // the floor
    if (!cfg.allowAnime && isAnime(t)) continue;                  // the anime ban
    if (ctx.watched.hasTitle(t.kind, t.id)) continue;             // drop what has been watched
    scored.push({ s: score(t, cfg.weights, ctx.year) + bonus, t });
  }
  scored.sort((a, b) => b.s - a.s || a.t.id - b.t.id);

  // Genre diversity: no genre may take more than genreCap slots in the first 3/4 of the page.
  const soft = Math.floor((limit * 3) / 4);
  const counts = new Map<number, number>(); const picked: Title[] = []; const deferred: Title[] = [];
  for (const { t } of scored) {
    if (picked.length >= limit) break;
    const crowded = cfg.genreCap > 0 && t.genreIds.some(g => (counts.get(g) ?? 0) >= cfg.genreCap);
    if (crowded && picked.length < soft) { deferred.push(t); continue; }
    t.genreIds.forEach(g => counts.set(g, (counts.get(g) ?? 0) + 1));
    picked.push(t);
  }
  for (const t of deferred) { if (picked.length >= limit) break; picked.push(t); }   // deferred titles fill what is left
  return picked;
}
```
`rankWith(titles, limit, cfg, ctx)` = `rankFeeds([{ titles, bonus: 0 }], ...)`.

**Which setting changes cost what:** weights, genre variety and the anime switch re-rank cached bodies (free). Minimum rating and markets change request parameters, so those lists are fetched fresh (the cache key changes). Any recommendation change reloads both Home shelves and Discover.

**Tests (required):** Bayesian pull (9.4 with 9 votes loses to 8.2 with 8000 votes); unreleased dropped; floor; anime ban only for ja/zh/ko animation (a Pixar film stays); watched dropped; genre cap defers but never loses titles; deterministic ordering with equal scores; weights sum to 1; home-market bonus decides near-ties only.

---

## 12. Mature-content filter (`data/mature.ts`, `storage/parentalCache.ts`)

**Setting:** "Block mature content", default **on** in the Android app; the web build has no such row and no filter at all (12). The decision comes from **IMDb's parents guide, category "Sex & Nudity"**, not from keywords and not from age certifications: a title is blocked when its severity is **Moderate or Severe** (`>= 2`). Mild (1) is **not** blocked (it is IMDb's rating for ordinary PG-13 and TV-14 content and would hide half the catalogue). An R-rated horror with no sexual content stays; an R-rated erotic thriller does not. **Unknown is not blocked**: a title with no IMDb id, no guide, or no Sex & Nudity category stays visible; a failed lookup also keeps the title.

```ts
export const ENDPOINT = 'https://api.graphql.imdb.com/';
export const NONE = 0, MILD = 1, MODERATE = 2, SEVERE = 3;
export const blocks = (severity: number) => severity >= MODERATE;
export const severityOf = (text: string): number | null =>
  ({ none: 0, mild: 1, moderate: 2, severe: 3 } as Record<string, number>)[text.trim().toLowerCase()] ?? null;
export const BATCH = 24;                       // titles per GraphQL request (IMDb truncates huge documents)
export const CONCURRENCY = 24;                 // parallel external_ids lookups
export const UNRATED_TTL_S = 3 * 24 * 3600;    // an empty answer is remembered for 3 days
```

**Two hops per title** (TMDb knows the TMDb id, never the IMDb one):
1. `GET {kind}/{id}/external_ids` through the TMDb client (cached 30 days) gives `imdb_id`.
2. One **batched GraphQL POST per 24 ids** to `ENDPOINT` with headers `content-type: application/json` and `x-imdb-client-name: imdb-web-next`. Build the query with field aliases:
   `query{ t0: title(id: "tt...") { parentsGuide { categories { category { id } severity { text } } } } t1: ... }`
   For each alias, find the category whose `category.id` is exactly **`"NUDITY"`** (that is IMDb's id for Sex & Nudity) and map its `severity.text` with `severityOf`. An alias whose `parentsGuide.categories` is missing, or that has no `NUDITY` entry, is **unrated**. Match aliases back to ids by **position** so a missing title never shifts the rest. The IMDb web page itself is bot-blocked (HTTP 202, empty body); only the GraphQL endpoint answers.
3. Batches run **together** (`Promise.all`), not in series.

**Cache (`parental` key):** `items[imdbId] = severity`; ids with no Sex & Nudity entry go to `unrated[imdbId] = askedAt` and are not asked again for 3 days. `known(id)` is true when rated or recently answered. A lookup that changes nothing writes nothing.

```ts
export async function filterPools(client: TmdbClient, pools: Title[][]): Promise<Title[][]>   // one pass over all pools (a title in two markets is judged once)
export async function filter(client: TmdbClient, titles: Title[]): Promise<Title[]>
// internals: keep(client, titles): boolean[]  -- resolve imdb ids with a 24-wide pool (a slow lookup must not hold finished slots idle),
// collect ids that are neither rated nor recently unrated, one batched lookup for them, then
// mask[i] = imdbId ? !(cached(imdbId) !== undefined && blocks(cached(imdbId))) : true
```
A page of 20 titles costs 20 `external_ids` requests (24 in flight, so one wave) plus one IMDb query; the second time the page is shown it costs nothing. Both answers are cached on disk (a month and 3 days). Log `kept N of M in X ms` in dev.

**Where it runs:** after the TMDb candidates are fetched and **before** ranking, on Home shelves (pools and trending), Discover browse (merged candidates) and Discover search results. It does not run on the hero (the hero has the PG-13/TV-14 certification cap instead) or on Continue Watching / Your Saved. Changing the switch reloads Home and Discover.

**Web behaviour (decided by the Phase 0/6 spike, recorded in `NOTES.md`):** `api.graphql.imdb.com` may refuse browser origins or lack CORS headers. **The web build has no mature filter at all.** `api.graphql.imdb.com` refuses browser origins (no CORS headers), and the only server-side alternative — TMDb's certification cap — is no substitute: it also drops every film with no US rating and still admits plenty of titles rated moderate. So the toggle is not shown on the web (`canBlockMature` in `config.ts`), `blockMature` is forced to `false` (`storage/settings.ts`), and Home and Discover list the whole catalogue. The Android app keeps the filter as specified: IMDb's guide, the toggle in Settings. Never crash, never show an error, never turn the setting off by itself.

---

## 13. Home page (`pages/HomePage.tsx`)

### 13.1 Layout (top to bottom, one vertical `ScrollView`)
- Top padding `safeTop + 12`. Header row, height 48: **"Swift"** (34/700) on the left, a right-hand cluster of 46 round buttons (gap 12, vertically centred in the 48 row): the **Install button** (web only, only when applicable, 27.5) immediately left of the **search button**. Tapping search sets `searchFocus = true`, switches to Discover and focuses its field.
- 24 gap between blocks (`space[5]`).
- **Hero pager** (6.6), when there is at least one slide.
- **Continue Watching** shelf (when `progress` has resumable entries).
- **Your Saved** shelf (when `watch_later` is non-empty).
- **Suggested Movies** shelf, **Suggested TV Shows** shelf.
- Bottom padding `32 + 112` (room for the floating tab bar).
- While loading with nothing to show: centered "Loading your catalogue…" (13, `textSecondary`) in a 120 high block. On failure with nothing to show: a 76 high `surface` card, radius 16, message (13, `textSecondary`, wraps) and a **Retry** pill (84 x 36, `surfaceElevated`).
- The page fades in once (`motion.slow`).
- Shelf order is **fixed**; each shelf appears as its data lands (do not wait for all of them).

### 13.2 Data flow (`useHomeData`)
Constants: `ROW_LIMIT = 14`, `HERO_COUNT = 5`.

1. **Instant paint:** hydrate every list from the TMDb disk/memory cache first; the page paints before the network is touched. Then refresh in the background (stale-while-revalidate). Never clear what is on screen while refreshing.
2. **Hero:** for each market region fetch `heroRequest(kind, region, minRating)` for **movie and tv**, merge, apply nothing else from the mature filter (the certification cap covers it), `rankFeeds` with config, then **take the top `HERO_COUNT` (5)** keeping a movie/tv mix (alternate kinds when both exist). Each slide needs a backdrop; slides whose backdrop never arrives show the card colour.
3. **Suggested Movies / Suggested TV Shows**: for `kind` in `[movie, tv]`: fetch `regionalPopular(kind, region, minRating)` for **every market** (page 1) plus `trending(kind)` in parallel (`Promise.allSettled`); apply the mature filter to the pools (`filterPools`) and to trending (`filter`) when enabled; then
   `rankFeeds([...pools.map((p, i) => ({ titles: p, bonus: i === 0 ? HOME_MARKET_BONUS : 0 })), { titles: hot, bonus: TRENDING_BONUS }], ROW_LIMIT, cfg, ctx)`.
   If every list failed, show the error (13.1) with the first failure's user message; if some succeeded, show what arrived.
4. **Your Saved**: straight from `watch_later` (no network), newest first; patch artwork as it loads.
5. **Continue Watching**: from `progress` (section 17.9), `ROW_LIMIT` 14, entries with `positionMs >= MIN_RESUME_MS (3000)` and not finished; rebuilt whenever playback ends. Warm the **first** entry's sources as soon as the row paints.
6. **Poster artwork** is requested per card with the card's own size (19). Cards lay out at final size before the image arrives so nothing jumps.
7. **Shelf taps** are routed by **heading**, not index (rows arrive in any order): `onOpen(heading, cardIndex)`.
8. **Reloads:** a change to mature, anime, markets, minimum rating, ranking or variety calls `reload()`; the watched set changing re-reads the eye badges onto the cards on screen **without** reloading artwork.
9. Prefetch stream sources for the **current hero title** once it is on screen (16.7).

### 13.3 Backdrop wiring
`onIndexChange(i)` from the pager and `onSlidesChange` set the shared backdrop (6.5) from slide `i`; if that slide's blurred artwork has not landed yet, do nothing (keep the previous).

---

## 14. Discover page (`pages/DiscoverPage.tsx`)

### 14.1 Layout
Transparent page over the backdrop. Top padding `safeTop + 12`. Large title **"Discover"** (34/700, 48 high). Below, a row (height 46, gap 12): the **filter button** (46 round `surface`, with an 8 px `accent` dot top-right while any filter is active) and the **search field** (flex 1, height 46, radius 23, `surface`, 1 px `accent` border only while focused; search glyph 20 at the left; text input white 16; the placeholder **"Search movies and shows"** is drawn only while the field is empty **and unfocused**, which avoids it flashing over freshly typed text).
Below: the grid.

### 14.2 Grid
Two columns, `FlashList numColumns={2}`, cell width = `(screenWidth - safeLeft - safeRight - 16*2 - 12) / 2`, gap 12, side padding 16, bottom padding `112` (tab bar). Cards are `GridCard`. States: loading (a 56 high block with a 40 x 4 indeterminate bar), error (90 high, message + tap-to-retry), empty ("Nothing matches these filters." with no query, or `No results for “<query>”.` with one; use typographic quotes U+201C/U+201D). The grid **keeps loading the next page by itself**: trigger when the distance to the end is under **1200 px**, and also run a 1 s interval while the page is focused that asks for the next page whenever the end is within reach (a page shorter than the screen never scrolls, so `onEndReached` alone is not enough). Never request a page while one is loading or when `page >= totalPages`.

### 14.3 State (`useDiscover`, zustand)
`query, filters {kind, genre, year, rating, sort}, titles, shown:Set<string>, page, totalPages, loading, error, generation`. **Every reload bumps `generation`; any response carrying an older generation is dropped.** The state survives tab switches (Discover stays mounted).

### 14.4 Search
- Typing: a **320 ms debounce** after the last keystroke; fire only if the text is still the latest. Keep printable text only (strip control characters, including a committed newline from an IME). **Enter** trims, hides the keyboard (`Keyboard.dismiss()` plus `blur()`) and searches immediately.
- Opening Discover from Home's search button sets `searchFocus`; after one short beat (about 120 ms, the field must exist and be on screen before Android raises the keyboard) focus the field, then clear the flag.
- A trailing four-digit year is a **year filter**, not part of the text: `"snow bride 2013"` → text `snow bride`, year 2013. A bare year (`"2013"`) is left alone. Split only when the last token matches `^(19|20)\d{2}$` and some text remains.
- **Search is a lookup, not a recommendation:** request `search/multi?query=<text>&page=<n>`, then apply **only** the mature filter (when on), the kind filter, the year (query year, else the year filter) and de-duplication; keep TMDb's relevance order; `take(20)`. The rating floor, anime ban, watched filter and genre cap **do not apply** (they would hide an exact match: a 6.3 film must be findable). Drop non-movie/non-tv results (people).

### 14.5 Browse and filters
Labels (`KINDS`, `GENRES`, `YEARS`, `RATINGS`, `SORTS`):
- **Type:** `All`, `Movies`, `Shows`
- **Genre** (name, movie id, tv id): Any `—`; Action 28 / 10759; Comedy 35 / 35; Drama 18 / 18; Crime 80 / 80; Mystery 9648 / 9648; Sci-Fi 878 / 10765; Fantasy 14 / 10765; Thriller 53 / none; Horror 27 / none; Romance 10749 / none; Animation 16 / 16; Documentary 99 / 99; Family 10751 / 10751. A kind with no id for the chosen genre is **skipped** (never queried with a wrong id).
- **Year:** `Any`, then the 7 most recent calendar years descending from the current year (2026, 2025, … 2020 today; generate from the clock), then `2010s`, `2000s`, `1990s`.
- **Rating:** `Any`, `6+`, `7+`, `8+` (min rating 0 / 6 / 7 / 8).
- **Sort:** `Popular`, `Top rated`, `Newest`.
- Active-filter count = number of the five values that are not their first option.

**Default view** (all five at their first option, no query): ranked mix of what is popular in the viewer's markets. For each market and each kind fetch `regionalPopular(kind, region, minRating)` page `n`; **on page 1 only** also fetch `topRated(kind, region, minRating)` for each market and kind, and `trending(kind)` for each kind (the weekly list is finite; repeating it per page would loop). Mature-filter the pools (`filterPools`) and trending, then `rankFeeds(pools with bonus HOME_MARKET_BONUS for the first market, trending with TRENDING_BONUS, limit 20)`. `totalPages = max(page counts)`.

**Filtered view:** for each selected kind (both when `All`), build params and fetch **two TMDb pages per screen page** (`first = max(1, 2*page - 1)`, `first + 1`) so the ranker has twice the candidates while the grid still advances one page at a time:
```ts
function discoverParams(kind, f, genreId, cfg): Params {
  const newest = kind === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc';
  const yearKey = kind === 'movie' ? 'primary_release_year' : 'first_air_date_year';
  p.sort_by = f.sort === 1 ? 'vote_average.desc' : f.sort === 2 ? newest : 'popularity.desc';
  p['vote_average.gte'] = Math.max(ratingFloor(f.rating), cfg.minRating).toFixed(1);  // pills can raise the bar, never lower it past the recommendation floor
  p['vote_count.gte'] = 150;                                                          // one vote floor for every sort, including Top rated
  if (f.year === 0) p[kind === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte'] = today();  // nothing unreleased unless a year is pinned
  if (genreId) p.with_genres = genreId;
  if (f.year >= 1 && f.year <= 7) p[yearKey] = currentYear - (f.year - 1);
  else if (f.year >= 8) { const start = f.year === 8 ? 2010 : f.year === 9 ? 2000 : 1990; p[`${prefix}.gte`] = `${start}-01-01`; p[`${prefix}.lte`] = `${start + 9}-12-31`; }
}
```
Interleave the kinds (`movie, tv, movie, tv, …`) so `All` never shows twenty movies before the first show; mature-filter the merged list; `rankWith(merged, 20, cfg)`; `totalPages = ceil(min(per-kind totalPages) / 2)`, at least 1. If every kind fails, surface the error. De-duplicate against `shown` so a repeated title never adds a second card.

### 14.6 Filter sheet
A spring `Sheet` (6.4) from the status-bar offset (`safeTop + 44`) to the bottom edge; **height = the filter groups' actual height** (collapsed groups make a compact card; it grows as groups expand, capped at the screen, after which the list scrolls). Contents stop above the tab bar (`82 + safeBottom`). A dimming scrim over the grid appears with the sheet and a tap closes it. The sheet swallows touches on padding and gaps.
- Header: "Filters" (17/700) and a 30 X button.
- Five groups; each: heading (13/600 `textSecondary`) and a **3-column grid of pills**, cell = `(available - 16) / 3`, height 36, radius 18. Selected: white fill / black text; others `surface` / white text. **Six options are visible at rest (two rows)**; a group with more than 6 options shows `See more..` (24 high, accent) which expands, then `See less..` after the last option. `Type` has 3 options and never reserves a second row.
- Footer (52 high): **Reset** (108 x 48 secondary) and **Show results** (flex, 48 primary white). Reset restores every group to its first option; Show results applies, closes and reloads. Changing a pill only edits the draft; nothing reloads until Show results.
- Opening and closing use the spring (open: stiffness 270, damping 21; close: critically damped).

---

## 15. Detail page (`pages/DetailPage.tsx`)

Opaque `bg` page over everything; a vertical `ScrollView`. **Opening** lifts the page into place (translateY ~24 → 0, opacity 0 → 1, `motion.slow`). **Closing** unmounts the page in the same frame Back runs, with the navigation already mounted in its final place underneath: no exit animation, and nothing pops in or re-adjusts 0.15-0.2 s later. Armed once (no per-frame re-arming). System Back closes it.

### 15.1 Header (height 460)
Backdrop (`w780`, cover, `surface` behind it) with a bottom gradient `transparent 20% → #0A0A0CE6 88%`. Top-left **Back** (40 round, `#14141ACC`, 1 px hairline, pressed `#2A2A33E6`, chevron glyph) at `safeTop + 8`, left 16; top-right **Save** (40 round, same style; **solid white with a dark bookmark when saved**), right 16. Bottom block (height 118, side padding 16, gap 8, anchored to the artwork bottom): **title** (30/700, up to 2 lines), then a 22 high row: meta `2008 · 8.6 · 59 min` (13, `textSecondary`) and, when known, a **certification chip** (min 34 wide, 20 high, radius 5, `#2A2A33`, 10/600 text, e.g. `TV-MA`, `R`).
Meta line: year · rating (1 decimal) · runtime (`59 min`; for runtimes of 60+ minutes keep minutes as the original did).

### 15.2 Body
- **Overview** (14, `textSecondary`, wraps), hidden when empty.
- **Pills row** (gap 12): **Play** (primary white, flex, 48, black triangle + "Play") and **Save / Saved** (secondary `surfaceElevated`, 140 wide). Saving toggles `watch_later` and shows a toast: **"Saved to Watch Later"** / **"Removed from Watch Later"**.
- **Tabs:** `About` and, for shows only, `Episodes` (15/600, gap 24). Each label and its 2 px underline share one hit box sized to the text; underline is white on the active tab and transparent otherwise. A 1 px `separator` rule beneath. **A show opens on Episodes, a film on About** (seed from `startTab` at mount; a `changed` handler alone would not fire for the initial value).
- **About tab:** rows 26 high, label 110 wide (13, `textSecondary`) + value (13, white): **Genres** (em dash `—` when empty), **Released** (`31 Jul 2026` or `—`). Then a **rating card** (88 high, radius 16, `#121216B8`, 1 px hairline): a star (yellow) and the number (24/700; `Not rated yet` when empty) with the caption **"TMDb rating"** (11, `textSecondary`) directly beneath, both centred on the star's centre line.
- **Episodes tab:** a horizontal strip of **season chips** (height 38, radius 19, selected `#FFFFFF` with dark text, others `#17171ECC` with hairline, label `Season N` or `Specials`; each chip's whole rectangle is its hit box; the chip stores its real `number`, because specials come first and **an index would open the wrong season**). Under it, **episode rows** (78 high, radius 14, `surface`, 1 px hairline, pressed `surfaceElevated`): still on the left (104 wide x 62, radius 8, `surfaceElevated`, shown **sharp**, with the yellow eye badge when watched), then title `Name (number)` (14/600, 1 line) and meta (11, `textSecondary`: `S1E2 · 41 min`). Tapping a row plays that episode.
- Error text (13) inline under the tabs when a load fails; a season with no episodes toasts **"This season has no episodes yet"**.

### 15.3 Behaviour
1. **Load** (generation-guarded): detail (24 h cache) with certification, backdrop, saved state, and for shows the **selected season's** episodes (default: the first season with episodes, preferring season 1 over specials). Paint the title/artwork from the card the user tapped immediately, then fill in.
2. **Prefetch** stream sources for the film (or, for a show, the first episode of the season on screen) as soon as the page opens (16.7). Re-prefetch when the season changes.
3. **Play** on a film: open the player with `{ kind:'movie', id, title, posterPath }`. On a show: play the **first episode of the season on screen**; a tapped row plays that episode.
4. **Next-episode chain:** the player target for an episode carries the **entire rest of the season** (an ordered list), not just the next one; advancing consumes one entry and the Next button remains until the season ends. (A one-hop chain lost the Next button after the first hand-off.)
5. The watched store re-reads onto the rows when the player closes so a finished episode grows its eye without reloading stills.
6. Watched eye on a show's card = any finished episode.

---

## 16. CinePro Core, running locally on the device and in the browser (`core/`, `src/engine/`)

**Requirement:** CinePro's stream discovery must execute **on the user's device**: inside the Android app and directly inside the browser. No remote CinePro, no VPS, no serverless function, no proxy server, and (unless genuinely unavoidable) no local HTTP server.

> **Scope note for the agent:** do not write, rewrite or add provider modules. The portable core is a **build-time adaptation of the pinned upstream CinePro code** (and, where audits pass, the reference app's own resolver adapters), plus small hand-written runtime glue. Hosting, adapting, supervising and consuming the providers is this chapter's job; their scraping logic stays upstream's.

### 16.1 What the investigation found (inspected 2026-11-27; re-run the audit against the pinned commit)
Upstream: `github.com/cinepro-org/core` (the reference app pinned commit `98ba005f75d2675877774f5a676b3bc1c4150c27`; re-check at build time).
- **Dependencies:** `@omss/framework`, `crypto-js`, `cheerio`, `dotenv`. The framework is a Fastify + ioredis **server** (`@omss/framework` 1.1.x: Fastify, `@fastify/cors`, `ioredis`, a proxy service, a health service, a TMDb service, a source service). That server layer is **not needed** locally.
- **Providers:** 17 provider folders (`02moviedownloader, anyembed, cinesu, fmovies4u, fshare, icefy, peachify, popr, streammafia, tulnex, vidapi, videasy, vidnest, vidrock, vidsrc, vidzee, vixsrc`), about 5,800 lines of TypeScript, all of them talking to the network through `fetch(...)` (about 46 direct calls and 20 through a provider-local `this.fetch` helper).
- **Node-only surface is tiny.** Providers import only `@omss/framework` (35 imports: `BaseProvider` and types), Node's `crypto` (4 files: `createHash` and `createDecipheriv` in two providers; `webcrypto.subtle` in two more, using `AES-CBC`, `AES-GCM`, `HMAC`, `PBKDF2`, `SHA` digest, `importKey/decrypt/encrypt/sign/deriveKey/exportKey`) and `crypto-js` (one AES decrypt). They use `Buffer` (16 places), `atob`, `TextEncoder/TextDecoder`, `URL`/`URLSearchParams` and one `AbortSignal.timeout`. **No filesystem, no child process, no sockets, no native addons.** `cheerio` is a dependency but is not imported by providers or utils (re-verify).
- **`BaseProvider` is thin:** a static proxy config, `cleanThirdPartyProxy(url)` (pure string logic over `streamPatterns` and `knownThirdPartyProxies`), `createProxyUrl(url, headers)` / `createRelativeProxyUrl` (they wrap a stream URL and the headers it needs into a `/v1/proxy?data=...` URL for the **server's proxy**), and `healthCheck()`.
- **What the server proxy did for the reference app** (and what must be replaced): (1) attach provider-required request headers (`Referer`, `User-Agent`, `Origin`) to stream requests; (2) rewrite HLS manifests so every child URL also goes through it; (3) strip subtitle renditions Media3 cannot play; (4) guard loopback targets. Without a server, (1) and (2) become **per-source headers handed to the player** (Android) and are **impossible** in a browser (16.2).
- Providers set `User-Agent` (27 places), a few `Sec-Fetch-*` and one `X-Requested-With` header. Those are exactly the headers browsers will not let page code set.
- The reference app also ran extra resolver adapters (`reference/engine/resolvers/`, written against Node and not inspected here). Treat each as a candidate: audit it with the same allowlist (16.3) and include it only if it passes; otherwise leave it out and record the coverage loss.

### 16.2 Decision and the honest compatibility picture

**Options evaluated**
| Option | Verdict |
|---|---|
| A. Embed Node (nodejs-mobile) + loopback HTTP server, as the reference app did | Works on Android only, +40 MB per ABI, separate process and token plumbing, a local HTTP server (the brief says avoid), nothing shareable with the browser. **Plan B2 only** (16.8). |
| B. **Portable core**: bundle CinePro's *provider layer* with a thin shim for `@omss/framework` and `crypto`, run it in Hermes (Android) and in the browser | **Chosen.** One TypeScript bundle, no server, no extra runtime, ships and hot-updates with the app JS, shares code across platforms. |
| C. WebAssembly or a Rust port | Rejected: the providers are I/O and string logic; WASM buys nothing and costs a rewrite. |
| D. Reimplement providers by hand | Rejected: duplicates upstream, rots instantly, and is out of scope (rule above). |
| E. Hosted proxy / Cloudflare Worker / any serverless relay | **Forbidden by the original requirements.** Not implemented, not offered as a hidden fallback. **Superseded for web by 16.9 (2026-12-08):** one self-hosted Node gateway on Oracle Always Free, used only for the discovery/media hosts on the measured allowlist. The browser core and all provider logic still run on the device; Cloudflare Workers and third-party relays remain forbidden. |

**Android:** feasible. React Native's `fetch` is not bound by browser rules: any header (including `User-Agent`, `Referer`, `Origin`, `Cookie`) can be set and any response can be read. Hermes needs polyfills for a few web APIs (16.3). Stream headers are applied by `react-native-video` through `source.headers`. Full coverage is expected, **confirmed by the Phase 0 spike**.

**Web: a hard platform limit (document it, design around it).**
1. Browsers **forbid** page code from setting `Referer`, `Origin`, `Cookie`, `Host`, `Sec-*` and (in practice) `User-Agent`. Provider endpoints that check them reject the request.
2. A cross-origin `fetch`/XHR can only **read** the response if the target sends `Access-Control-Allow-Origin` (and answers preflights for any non-simple header). Provider sites and embed hosts overwhelmingly do not.
3. `hls.js` uses XHR/fetch, so manifests and segments need CORS as well. Native `<video src>` playback (Safari native HLS, plain MP4) does **not** need CORS to play, but cannot send custom headers either.
4. Mixed content: an `http://` stream cannot play inside an `https://` page.
Result: **only providers whose discovery endpoints answer CORS, and stream hosts that play without custom headers, can work in the browser.** Expect partial coverage; it can be zero for some titles. This is a property of browsers, not a defect to engineer around with a hidden relay.

**Amendment (2026-12-08).** The measured gap is now bridged, explicitly and only where it was measured, by the optional web gateway in **16.9**: CORS-closed *discovery* for VixSrc, and discovery plus header-gated *media* for OneTouchTV and VidLink. CastleTV still plays directly, VixSrc media still plays directly, and no provider is enabled just because the gateway exists. The browser's codec limits (`mkv`, DASH, HEVC without decoder support) are unchanged.

**What the web build does about it**
- Ship only providers **proven** in a browser (`providers.allowlist.json`, `web` list; measured in Phase 0/6, not assumed). Each provider has a status per platform: `ok | partial | blocked | untested`.
- Fan out in parallel exactly as on Android, with a shorter per-provider timeout; a CORS/network failure is a normal "provider unavailable" outcome and costs no more than the timeout.
- Send only "simple" request headers from the browser (16.4) so requests avoid preflights and have the best chance.
- Set `<meta name="referrer" content="no-referrer">` and `Referrer-Policy: no-referrer` (28.3) so stream hosts that reject foreign Referers see none.
- If a title has **no** browser-compatible source, the player shows a clear message ("This title can't be played in the browser. The Android app has the full set of sources.") with the Android download action (27.3), never an endless spinner.
- Document in `NOTES.md` which providers work where, how that was measured, and the date.
Considered and **not** adopted: a browser extension with host permissions (not a website/PWA), a user-supplied proxy URL setting (reintroduces a server; leave as a future, explicitly separate decision), Electron/Tauri (not requested).

### 16.3 Build pipeline (`core/build.mjs`, run by `npm run core`)
1. **Vendor** upstream at the pinned commit into `core/.vendor/` (gitignored). Fail on a dirty tree or a commit mismatch. Pin and audit the `@omss/framework` version too.
2. **Select** only `src/providers/**`, `src/utils/**`, `src/streamPatterns.ts`, `src/thirdPartyProxies.ts`. `server.ts` and the framework's Fastify/ioredis/proxy code are never bundled.
3. **Audit** every file: allowed imports are the shim aliases (`@omss/framework`, `crypto`), `crypto-js`, `cheerio/slim` (if actually used), relative imports. Anything touching `fs`, `net`, `http(s)`, `child_process`, `zlib`, `stream`, `worker_threads`, native addons, headless browsers, or Redis **fails the build** and the provider is excluded with a reason in `providers.manifest.json`.
4. **Shim** with esbuild `alias` and `inject`:
   - `@omss/framework` → `core/shims/omss-framework.ts`: exports `BaseProvider` (abstract: `id, name, enabled, BASE_URL, HEADERS, capabilities, getMovieSources(media), getTVSources(media, s, e), healthCheck()`), the provider types the sources import (derive the exact list with `grep` over the vendored imports and from `@omss/framework`'s `.d.ts`), `cleanThirdPartyProxy` ported **unchanged**, and **`createProxyUrl(url, headers)` reimplemented to return the URL untouched while recording `headers` in a `headerRegistry: Map<url, headers>`**. The runtime attaches the recorded headers to the resulting source (16.5). `createRelativeProxyUrl` is the same.
   - `crypto` → `core/shims/node-crypto.ts`: `createHash(alg).update().digest(enc)` and `createDecipheriv(alg, key, iv)` (`update/final`, CBC and any other mode the audit finds) built on `crypto-js`/`@noble/*`; `webcrypto` → `globalThis.crypto` on web and the **SubtleLite** polyfill on Android (16.4).
   - Polyfills injected for Hermes (`core/shims/polyfills.ts`): `URL`/`URLSearchParams` (`react-native-url-polyfill`), `TextDecoder` (verify Hermes first), `Buffer` (the `buffer` package), `AbortSignal.timeout`, `atob/btoa` if missing. **Web bundle gets none of them.**
   - `fetch` → `inject` a `swiftFetch` wrapper that routes through the platform HTTP adapter (16.4).
5. **Bundle** with esbuild to **ESM**, `target: es2020`, `minify`, `treeShake`, platform-neutral, no `process`, no `dotenv`. Output `core/out/swift-core.js` (expected well under 1 MB) and `core/out/providers.manifest.json`: `[{ id, name, supportsMovie, supportsTv, hosts[], usesHeaders: ['user-agent','referer',…], crypto: ['aes-cbc','pbkdf2',…], status: { android, web } }]` (hosts and headers extracted statically as hints, then overwritten by measured status).
6. Every patch asserts its anchor matched; a framework or upstream change that breaks one **fails the build** instead of shipping silently broken sources. Commit `core/out/` so a build needs no network.
7. The bundle is plain JS inside the app bundle: **EAS Update replaces it on Android, a Cloudflare deploy replaces it on the web**, with no extra asset mechanism.

### 16.4 Runtime glue (`src/engine/`, `src/platform/http.*`, `src/platform/crypto.*`)

**HTTP adapter (`platform/http`)**: `swiftFetch(input, init, ctx)` with `ctx = { providerId, signal }`:
- Common: merges the caller's `signal` with a **per-request timeout** (default 8 s Android, 6 s web), never retries blindly, returns the normal `Response`.
- **Android (`http.native.ts`):** pass headers through unchanged (including `User-Agent`/`Referer`/`Origin`; verify the installed RN version sends them), follow redirects, `credentials` default. Optionally clear cookies between titles. No CORS.
- **Web (`http.web.ts`):** `mode: 'cors'`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`; **drop every header except a safe list** (`Accept`, `Accept-Language`, `Content-Type` of simple types, `Range`) so requests stay "simple" and avoid preflights; record the dropped names for the Engine Lab. A `TypeError` is classified: if `navigator.onLine` is false → `offline`; else a control request to a known CORS-enabled endpoint (TMDb) decides between `offline` and `cors/blocked`.
**SubtleLite (`platform/crypto.native.ts`):** installs `globalThis.crypto.subtle` for Hermes with the exact subset the audit lists (today: `AES-CBC`, `AES-GCM`, `HMAC`, `PBKDF2`, `SHA-*` digest; `importKey`, `deriveKey`, `exportKey('raw')`, `encrypt`, `decrypt`, `sign`, `digest`) plus `getRandomValues`. Implement first with `@noble/ciphers` + `@noble/hashes` (pure JS, small, audited). **Measure in the spike:** if any provider's crypto step exceeds **400 ms** on a mid-range phone (PBKDF2 iteration counts are the usual cause) or an algorithm is missing, replace the hot paths with the Kotlin module `modules/swift-crypto` (`javax.crypto`, about 150 lines, same interface). Web uses the browser's real WebCrypto.

**Runtime (`src/engine/runtime.ts`)**
```ts
interface ProviderInfo { id: string; name: string; movie: boolean; tv: boolean; status: 'ok'|'partial'|'blocked'|'untested' }
interface ResolveOptions { signal: AbortSignal; platform: 'android'|'web'; preferredAudio: string[]; onBatch(b: SourceBatch): void }
interface SourceBatch { sources: StreamSource[]; subtitles: SubtitleTrack[]; final: boolean }
function resolve(target: PlayerTarget, o: ResolveOptions): Promise<ResolvedMedia>   // resolves when the first suitable batch is ready; onBatch keeps delivering later ones
```
**Algorithm (fast time-to-play):**
1. Pick enabled providers for the platform (`allowlist` ∩ supports the kind ∩ not circuit-broken).
2. **Fan out in parallel**, concurrency cap 8, one child `AbortController` per provider linked to the caller's signal, per-provider timeout (8 s / 6 s), a **global budget of 12 s**.
3. Each provider result goes through **normalise** (16.5): quality from URL/labels, dedupe key, dub/audio words, codec hints, headers from `headerRegistry`, type from URL/extension.
4. **Verification:** Android probes candidates with `Range: bytes=0-0` (450 ms, in parallel, only for the top few) and, for HLS masters, parses renditions/audio languages when the response is readable. Web does **not** probe cross-origin media (opaque); it relies on the player's error event and the fallback list.
5. **Emit the first batch as soon as one suitable source exists** and either its quality is at least 720p or **700 ms** have passed since the first arrival (a short grace window for a better one). Keep collecting; deliver later arrivals through `onBatch` so the player appends them to its fallback list. Do **not** wait for every provider.
6. **Cancel** everything still pending when the player opens something else, the user leaves, or the global budget ends.
7. **Circuit breaker:** a provider that fails or times out 3 times in a row is skipped for 5 minutes (in-memory); a success resets it.
8. `isSuitable(source, platform)`: has a URL, `streamable !== false`, type playable on the platform (web: `hls` and `mp4` only; `mkv`/`dash` excluded unless MSE support is proven), and on web `webPlayable` (16.5).
Empty answers are never cached. Successful answers are cached in memory for 10 minutes with an in-flight map so a Detail prefetch and the Watch tap join one scrape. **Do not persist source URLs** (they are often signed and expire).

### 16.5 Normalisation and header hand-off
Port the pure functions from `reference/engine/resolvers/index.cjs` to `src/engine/normalize.ts` with unit tests: `qualityFromUrl`, `dedupeKey`, the dub-word audio detection, `scoreSource`, `parsePlaylist` (HLS master: heights, audio languages, codec hints). `StreamSource` (section 8) gains `webPlayable: boolean` and `provider: string`.
- **Android:** `StreamSource.headers` = the headers the provider asked for (via `headerRegistry` and the provider's own result). They go to `react-native-video` as `source.headers` and apply to the manifest and every child request of that source. Pass the **type explicitly** (`type: 'm3u8'` for HLS, `'mp4'`, …): disguised URLs and wrong content types (a real case in the reference app) must not decide the demuxer.
- **Subtitle renditions Media3 cannot play** (the reference proxy stripped them): rely on the provider's VTT `subtitles` list for the menu and keep text-track auto-selection **off** for HLS text groups; if a manifest still fails because of them, mark that source `needsRewrite` and move on (and see Plan B1).
- **Web:** `webPlayable = (no required Referer/Origin/Cookie header) && type in {hls, mp4} && URL is https`. Sources that need headers are kept in the Engine Lab but never offered to the web player.

### 16.6 Capability matrix, gating and the Engine Lab
- `core/providers.allowlist.json`: `{ "android": ["id", …], "web": ["id", …] }`, produced by **measurement**, never by guess.
- `scripts/provider-matrix.mjs`: (1) runs every provider in **Node** against 3 known TMDb ids (baseline: "works where nothing is restricted"); (2) runs the same bundle in **headless Chromium** loaded from a local origin to reproduce CORS and header restrictions and classifies each failure (`cors`, `forbidden-header`, `mixed-content`, `status`, `timeout`, `parse`); writes `core/out/matrix.web.json`. (3) Android results come from the in-app Lab on a real device and are pasted into `core/out/matrix.android.json`.
- **Engine Lab** (`src/engine/lab.tsx`, hidden: tap the version in Settings 7 times; present in release builds): lists every provider with its platform status, runs a live test for a chosen title, shows per-provider time, error class, dropped headers, source count, qualities and whether each source is `webPlayable`, with a **Copy JSON** button. This is the day-to-day tool for deciding allowlist changes.
- Settings > System shows the provider count actually enabled on this platform (`Ready · 11 providers`).

### 16.7 Prefetch and caching
Triggers (and nothing else): the hero title once Home paints, the title (or first episode of the shown season) when Detail opens, the first Continue Watching entry when its row paints. Never at launch. All prefetches are abortable and are aborted when the page closes. A prefetch failure is silent. A cold resolve shows only the player's spinner and never blocks the UI thread.

### 16.8 Escalation plans (only if the Phase 0 spike fails; record the decision)
**Decision rule:** after the spike, if fewer than **8 of 17** CinePro providers work in Hermes with the shims, or HLS playback needs manifest rewriting, escalate in this order:
- **B1 (native only):** keep the portable core, add a tiny Kotlin module that gives ExoPlayer a custom `DataSource.Factory` (OkHttp) with per-host header rules and an `HlsPlaylistParser` hook for rewriting. No socket server, still in-process.
- **B2 (native only):** embed Node as in the reference app: the maintained digidem `nodejs-mobile` Android runtime in a separate `:engine` process, loopback HTTP, per-launch token, supervised and restarted by the app, built by `reference/engine/build.mjs`. This **is** a local HTTP server and therefore the last resort. If used, the web build still uses the portable core.
The web is unaffected by B1/B2 (its limits are browser limits, 16.2).

### 16.9 Web gateway (optional, web only; amendment 2026-12-08)
This is a deliberate, narrow amendment to working rule 7. It exists because the measurements in 16.2 left three providers one platform-specific step away from working, and neither a browser extension nor a public relay is acceptable. The service is a **single Node.js ESM process with no runtime dependencies**, deployed on Oracle Cloud Always Free (Ampere A1, ARM64 Ubuntu); `docs/gateway.md` is the run/deploy procedure.

**What runs where.**
- The CinePro core, adapters, ranking, player and all UI still run in the browser. The gateway hosts no provider logic and stores no media.
- Android keeps the existing direct transport (`src/platform/http.ts`); it never imports the gateway client.
- Web uses `src/engine/gateway.ts` only when `EXPO_PUBLIC_SWIFT_GATEWAY_URL` is set at build time. If it is empty, the gateway providers are not enabled and discovery stays direct, exactly as measured before this amendment.
- The single allowlist is `shared/gateway-providers.json`. The server validates it at boot; the client reads the same file. It names exact discovery and media hosts, the headers each provider needs, and whether media is relayed or direct.

**Provider scope (measured, not assumed).**
| Provider | Discovery | Media | Why |
|---|---|---|---|
| `ref-vixsrc` | gateway | **direct** | The API/embed host is CORS-closed; the measured `vixsrc.to` stream host already sends `ACAO=*`, so relaying media would waste bandwidth. |
| `ref-onetouchtv` | gateway | relay | The API is CORS-closed and the measured manifest needs a `Referer` a page cannot set. |
| `ref-vidlink` | gateway | relay | `vidlink.pro` answers 428 without `Referer: vidlink.pro`; that header is forbidden in page code. |
| `ref-castletv` | direct | direct | Measured end-to-end in the browser; the gateway stays out of it. |

`ref-4khdhub` (dynamic domains, mostly MKV), `ref-dahmermovies` (Cloudflare 403), `ref-streamflix` (MKV and unreachable CDN) and the dead adapters are **not** allowlisted; a relay cannot fix a 403, a container the browser cannot demux, or a dead host. The 17 CinePro providers still return zero sources on every platform measured.

**Endpoints.**
- `POST /api/proxy` — `{provider,url,method,body?,contentType?}`. Only a `webEnabled` provider and a host in its `discoveryHosts` are accepted. The server adds the provider's own headers; the browser sends none. The upstream status and a redacted final URL are returned (`x-swift-status`, `x-swift-final-url`) so the adapter sees the same `Response` shape it expects.
- `POST /api/media/sign` — `{provider,url}`. Only relay providers, only a host in `mediaHosts`. Returns a short-lived signed `/media?t=…` URL. Direct providers are refused here by design.
- `GET|HEAD /media?t=…` — verifies the HMAC token, re-validates the target, then streams. `Range` and `206` pass through; `HEAD` returns headers only; playlists are rewritten; segments are streamed and never buffered whole.
- `GET /health`, `GET /metrics` — liveness and aggregate counters (no URLs, tokens or IPs).

**HLS rewriting.** A relay that returns a manifest unchanged is broken, because children bypass it. Every playlist is resolved against the **final** URL after redirects and every URI is re-signed: master variants, media playlists, segments, `#EXT-X-KEY`, `#EXT-X-MAP`, `#EXT-X-MEDIA`, I-frame playlists, parts, preload hints and rendition reports. A child URI whose host is not on the provider's media allowlist fails the response instead of leaking a direct URL. `data:` keys and per-variant variables (`{$var}`) are left alone. Child tokens inherit the parent's expiry, so a playlist cannot extend a session indefinitely.

**Security.** Signed tokens are HMAC-SHA256 over `{url, provider, expiry, id}`; the server never stores them and never logs them. The token is not a capability to any URL: the provider and host are re-checked on every request. Outbound targets must be `https` (or explicit dev `http`), on port 443/80, without credentials, and must pass a host allowlist plus DNS resolution against a private/loopback/link-local/metadata blocklist (IPv4 and IPv6, including IPv4-mapped and NAT64 forms). Redirects are followed by hand, each hop re-validated, at most 5. Discovery and media header sets are server-side and strip `Cookie`/`Authorization`/`Host`. Request bodies are limited, rate limits are per source IP and split between discovery and media, upstream concurrency is bounded, timeouts and a media idle timeout abort the socket, and every error is a short code rather than an upstream body. The app contains no Oracle credentials and no token secret.

**Failure behaviour.** If the backend is unreachable, discovery fails like any other provider failure (no toast, no cached success); signing failures mark that source `webPlayable:false` and it is never offered as if it worked. A title with no playable source still shows the web-specific card from 16.2. The player only reports success after a decoded frame, so API tests are never presented as playback proof.

**Limitations (kept visible).** The gateway is a single process with in-memory rate limits and no HA; a restart invalidates outstanding tokens. It does not solve Cloudflare challenges, JS-built streams, DRM, accounts, or codec support. It sees the provider traffic from its own IP, not the user's. Bandwidth is minimised by preferring direct media and streaming segments, but relayed HLS still consumes egress. Media URLs expire; a paused tab may need a new resolve when it resumes after the TTL.

### 16.10 Security
No credentials leave the device except to their intended hosts. TMDb requests go only to TMDb. Provider requests carry only the headers that provider's own logic sets. Never log full stream URLs, keys or tokens (log the host only). The web bundle is public: the TMDb credentials in it are visible to anyone (10.1).

---

## 17. Player (`pages/player/`, `usePlayerSession.ts`)

*This chapter specifies the shared session and the Android adapter. The web adapter, added controls and desktop layout are in chapter 26; the shared/adapter split is summarised in 17.12.*

**Division of labour:** `usePlayerSession` (the controller) decides *what* plays: it resolves sources through the engine, ranks them, falls back down the list, owns subtitle, audio and quality choices, resume, progress saving and the next-episode hand-off. `react-native-video` only plays one URL at a time and reports state. The UI draws every control itself.

### 17.1 Types
```ts
interface PlayerTarget {
  kind: MediaKind; id: number; title: string; posterPath: string | null;
  season?: number; episode?: number; episodeName?: string;
  next?: PlayerTarget[];            // the rest of the season, in order (15.3 item 4)
  prev?: PlayerTarget[];            // earlier episodes of the season, nearest first (26.3)
  from?: 'continue';                // return to Detail on close
}
type Phase = 'resolving' | 'preparing' | 'playing' | 'paused' | 'ended' | 'error';
```
`targetKey(t)` = `movie:<id>` or `tv:<id>:s<season>:e<episode>`.

### 17.2 Opening (`open(target, startMs)`)
1. Bump `epoch`. **Every async step captures the epoch and aborts if it changed** (a resolve that finishes after the player was closed, or after another title was opened, must not start playing over the tabs).
2. Lock landscape, hide system bars (7.3). Show the player page immediately with the title in the top bar and a small centered **spinner** (no text; the title is already in the bar).
3. `resolve(target)` (16.4; joins an in-flight prefetch). While waiting, the spinner stays. Failure or zero sources → error state (17.10).
4. Compute `preferredAudio` (17.5), then **rank sources** (17.3) and keep the ordered list in the session.
5. Prepare rank 0 at `startMs` (resume position; clamp to `duration - 1500 ms` when known).

### 17.3 Source ranking
Primary score tuple per source (compare lexicographically, higher is better):
```ts
(streamable?1:0, videoPlayable?1:0, audioPlayable?1:0, qualityScore, hasPreferredAudio?1:0, codecIsHevcOrAv1?0:1, isHls?1:0)
```
- `qualityScore(quality)`: the number in the string (`"1080p"` → 1080), `"Auto"`/unknown → 0 for tuple purposes but sorted just above 0 so an unlabeled HLS master is not buried; use the highest entry of `heights[]` when `quality` has no number.
- `videoPlayable` / `audioPlayable`: from the **device codec list** (17.6): a source whose video codec is not decodable ranks below one that is; a source whose only audio codec is undecodable would play a silent picture and ranks below one that can be heard. Unknown codec (`''`) **never counts against** a source; an empty device list means "unknown" and changes nothing.
- `hasPreferredAudio`: any of `source.audio` (normalized with `languages.normalize`) is in `preferredAudio`.
- **Latency tiebreak (Android only; web skips probing, 16.4):** probe every source in parallel with `GET` + `Range: bytes=0-0`, **450 ms** total timeout (300 ms connect), headers = the source's own `headers`. A probe passes on 200/206/301/302. Order = primary score desc, then lower latency (failed probes last), then original index. Skip probing when there is only one source.

A source's own `headers` (such as `Referer`) are sent to that source's own host only (they are set per source, never globally).

### 17.4 Preparing a source (`react-native-video`)
```tsx
<Video
  source={{ uri, headers, textTracks /* side-loaded VTT from the engine, 17.7 */ }}
  paused={!playing} rate={1} resizeMode={['contain','cover','stretch'][aspect]}
  selectedVideoTrack={cap ? { type: 'resolution', value: cap } : { type: 'auto' }}
  selectedAudioTrack={audioSel} selectedTextTrack={textSel}
  bufferConfig={{ minBufferMs: 8000, maxBufferMs: 45000, bufferForPlaybackMs: 700, bufferForPlaybackAfterRebufferMs: 1500 }}
  progressUpdateInterval={250}
  onLoad={…} onProgress={…} onBuffer={…} onEnd={…} onError={…} onVideoTracks/onAudioTracks/onTextTracks via onLoad
  onTextTrackDataChanged={…}   // cues for the app-drawn captions (17.7)
  playInBackground={false} playWhenInactive={false} controls={false}
  style={StyleSheet.absoluteFill}
/>
```
- **Buffer tuning (measured, keep):** min 8 s, max 45 s, start playback after 700 ms, resume after a rebuffer after 1500 ms (`prioritizeTimeOverSizeThresholds` if the prop exists). Verify each prop name against the installed version; if `bufferConfig` cannot express the original `DefaultLoadControl` values, add them in a tiny patch via a config plugin or `patch-package` and note it.
- **Headers (Android):** `source.headers` carries the headers the provider asked for (16.5) and nothing else. **Verify on a real header-gated HLS source** that the headers apply to the manifest **and every segment/child request** (ExoPlayer default data source properties normally do) and that playback works with no proxy. If they do not, escalate per 16.8 (B1: a native `DataSource`), never to a server; record the decision. (The web build's separate, allowlisted gateway is 16.9 and does not apply here.)
- **Disk cache:** the original cached watched segments on disk (resume, scrub back and reopen cost no network). If the installed `react-native-video` exposes a cache option for Android (`bufferConfig.cacheSizeMB` or similar), enable it with ~200 MB; otherwise skip it and record that in `NOTES.md`.
- **Surface type:** prefer the default `SurfaceView` for performance; the controls and captions are RN views drawn above it. If overlay views are hidden behind the video on a device, switch to `useTextureView` and record it. Test overlays (controls, sheets, captions) over the picture on a real device first thing in Phase 8.
- **Stall guard:** if no first frame arrives within **7.5 s** (both progressive and HLS), or playback stalls in buffering for more than **15 s**, treat the source as failed and move on (17.8).
- Decoders: allow software fallback and multiple decoders (`enableDecoderFallback` if exposed). A file whose only audio track cannot be decoded plays **without sound** rather than being refused (17.5).

### 17.5 Audio
- `preferredAudio(original, titleKey)` builds the ordered list: the **title's own language first** (an English title should sound English even when the file lists another dub first), then a **menu pick for this title** if one exists (keyed per title, so switching source, falling back or resuming keeps the chosen sound while another title starts from its own original language), then the **Settings audio language** if set, then `en`. All codes pass through `languages.normalize`.
- On `onLoad`, take the track list. **Menu rows = tracks this device can decode** (a track whose codec the device list lacks is hidden). Labels: short language name (`Eng`, `Hin`), `Track N` when the container does not say; two tracks in one language are numbered.
- Apply the preference **before** the first frame where the API allows (a default track the device cannot decode would otherwise fail first). A pick in the menu is an **explicit selection of that exact track** (`{ type: 'index', value }`), because a language preference cannot choose between two tracks of one language and cannot switch at all when every track reports `und`.
- **Unusable audio retry:** if the selected track cannot be decoded, walk forward through the remaining ranked sources that declare a wanted language; keep a `leftBehind` set so the walk never goes backwards or repeats, and a `forced` marker (`sourceRank:menuIndex`) so a track report does not trigger the same switch twice. If nothing is usable, play the picture silently.

### 17.6 Device codec list (`modules/swift-codecs`)
`getDecoders(): { video: string[]; audio: string[] }` from `MediaCodecList(REGULAR_CODECS)`, named the way the engine names codecs: video `avc`, `hevc`, `av1`, `vp9`; audio `aac`, `ac3`, `eac3`, `opus`, `mp3`, `dts`, `flac`. Call once at boot and cache. Empty lists mean unknown (ranking unchanged). This lets an HEVC-only list on a phone with no HEVC decoder skip straight to an H.264 source instead of burning the first-frame guard.

### 17.7 Subtitles and captions
- **Menu** = `Off` + (a) the engine's side-loaded tracks, one per distinct language (the engine often gives only a display label and no `language`; derive the code from the label via `codeForName` so English / German / Greek stay three choices, and never collapse everything to `und`) + (b) text tracks baked into the stream (`onLoad` text tracks). The menu button label shows the selected language or "Subtitles".
- The **caption language chosen in Settings** seeds the selection at the start of each title (empty = Off). A pick in the menu is remembered **for the next episode in this session** (not persisted across launches).
- **Rendering:** captions are drawn by the app on top of the picture: **white 18-20 sp text with a thin black edge and no plate**. React Native `Text` has no reliable stroke, so draw the edge as four offset copies (±1 px) of the same line **under** the white line. Position: bottom centre, above the bottom bar when controls are visible, lower when hidden. Feed it from `onTextTrackDataChanged`; clear the line when the cue ends.
- Side-loaded WebVTT is passed as `textTracks` (`{ title, language, type: 'text/vtt', uri }`); the URLs are the providers' own, fetched with the same headers rules as streams. If the library cannot load a side-loaded track, fetch the VTT in JS and parse cues yourself (`webvtt.ts`, shared with the web player) and draw them with the same caption component.

### 17.8 Fallback and recovery
- `onError` (or a stall guard trip) on rank *k* → mark it failed, **prepare rank k+1 at the current position** (not zero). Keep going until the list is exhausted, then show the error card (17.10). Log the host of each failed source, never the full URL.
- Switching quality/source from the menu is a normal prepare at the current position.
- **Seek guard:** after a seek, ignore `onProgress` ticks that still report the old position until the player catches up (target within ~1.2 s or the ticks pass the target); otherwise the bar snaps to the end and back.
- On `onEnd`: save the finished state (17.9), then if `autoplay` and `target.next?.length`, open the next target at 0; else show the end state and close.

### 17.9 Progress, resume, watched
- **Save at most every 5 s while playing**, and on pause, close, source switch and app backgrounding (`AppState`). Save `{ id, kind, name, posterPath, season, episode, episodeName, positionMs, durationMs, updatedAt }`; TV replaces the previous episode of the same show and the entry moves to the front.
- **Watched at 90%** (`WATCHED_FRACTION = 0.90`): mark the exact film/episode in `watched` and remove its `progress` entry (once; remember `finished` so parking at the end does not rewrite the store every few seconds). When an episode finishes and a next one exists, the show reappears in Continue Watching at the next episode on the next save.
- **Continue Watching** shows entries with `positionMs >= 3000` (`MIN_RESUME_MS`) that are not finished; `fraction = positionMs / durationMs` (0 when unknown); `remaining = max(0, durationMs - positionMs)`. Tapping a card resumes the **exact position** (17.2) and opens straight into the player (7.1).
- After the player closes, refresh Continue Watching and the eye badges.

### 17.10 Error and loading states
- Waiting: only the small spinner, centred. Buffering: the word **"Buffering"** (13) under the top bar title while `onBuffer(true)`.
- Failure: a centred card over `bg` with the message ("Couldn't start playback" or the specific reason, e.g. "No sources found") and a **Back** pill (the failure card covers the bars, so it carries its own way out).

### 17.11 Layout, controls and gestures (landscape)
- The video fills the window. A **tap on the picture toggles the controls**; controls **auto-hide after 4 s** of playing (reset on any interaction; do not auto-hide while paused, buffering or a sheet is open). With controls hidden the video is the whole window (cinema mode).
- **Top bar:** 40 high, side padding `max(safeLeft, 16)`; a round **Back** button (44, glass: black at 75% opacity, hairline, shadow, white glyph) and the **title** (16/600, white, one line) on the same centre line; a gradient scrim that fades out, **no black band**. Back closes the player (hardware Back too).
- **Centre transport:** in landscape the cluster is **compact** (button box 44, play 56): **skip back 10 s** | **play/pause** (solid white circle, black triangle/bars drawn as shapes) | **skip forward 10 s**; the cluster is centred on the window axis. Skips clamp to `[0, duration]` and commit through one seek.
- **Bottom area:** time label `1:02:15 / 2:11:40` (13, tabular) on the left; the **seek bar** above the transport: 4 px track (`#FFFFFF33` rail, white fill), thumb stays inside the track at both ends; **drag preview:** while the finger is down the bar follows it locally and **exactly one seek goes out on release** (asking for a seek on every move stutters); progress ticks are ignored while dragging. Between ticks the fill **glides** (animate to the new value over ~250 ms) instead of stepping.
- **Menus row** (bottom-left in landscape): **Audio** button, **Subtitles** button, **Quality** button, and **Next** (only when a next episode exists). Right of the lock: the **picture size** button cycles `fit → crop → stretch → fit`; its glyph is the mode it will switch to.
- **Lock:** a lock button; while locked, all touches are ignored except an unlock button that appears on tap; controls hidden; rotation pinned.
- **Menus are bottom sheets** (6.4) with the player's styling: transparent black reaching the bottom edge, header with title ("Subtitles" / "Audio language" / "Quality") and an X, a clipped scrolling list of `PickerRow`s (height 44, 13 px), capped so a dozen subtitle languages scroll rather than run off-screen. Panel height = header + rows + `safeBottom`, **not** a screen-high wall. Same spring in, critically damped out. Tapping outside closes it.
- **Quality menu rows:** `Auto`, then **one step per ranked source** (so an extra provider at the same height is its own choice, labelled `1080p`, `1080p · S2`, … so duplicates are distinguishable without a host name), plus any rendition the playing stream's manifest offers by itself (`onLoad` video tracks). A step is either a **cap** on the current stream (Auto/own renditions: `selectedVideoTrack`) or **a different source** that must be prepared. The Settings default quality seeds the cap (`0` = Auto = uncapped; **do not cap in Auto**: the adaptive selector already picks, and capping hid every rendition above the cap from the menu).
- Orientation on entering: landscape; the first frame must not flash portrait. On leaving: portrait, bars restored, `useSettledInsets` (6.2).
- **Background:** pause and release when the app leaves the foreground (`AppState`), saving progress. Never decode in the background.
- Haptics: none. Sounds: none.

### 17.12 Platform split (read together with chapter 26)
- **Shared (identical on all platforms):** `usePlayerSession` (resolve, rank, fallback, resume, progress, audio preference, autoplay, next/previous), `Controls`, `SeekBar`, `Captions`, `PlayerMenus`, source ranking, the seek guard, quality steps, strings, motion.
- **Adapter-specific:** the surface and decoding (`react-native-video` + Media3 on Android, `<video>` + hls.js or native HLS on web), header injection (Android only), codec capability (17.6 on Android, `canPlayType` on web), orientation and system bars (Android only), fullscreen and Media Session (web only), wake lock (`expo-keep-awake` vs Screen Wake Lock).
- **Android differences to keep:** pause and release on background; landscape pinning; `source.headers`; stall guards; Media3 buffer tuning. **Web differences:** no header injection; no cross-origin probing; do not auto-pause on tab hidden (26.2); unavailable sources are reported to the user with the web-specific message (16.2).
- **Resolution timing:** the player opens the first suitable batch the engine emits (16.4) and appends later batches to its fallback list; it does not wait for every provider.
- **Controls added in this version** (speed, previous, desktop volume, gear popover, keyboard and mouse) are specified in 26.3 to 26.5 and apply to both platforms where relevant.

---

## 18. Settings page (`pages/SettingsPage.tsx`)

Transparent page over the backdrop. Top padding `safeTop + 12`, title **"Settings"** (34/700, 48 high). Content is a vertical `ScrollView`, side padding 16, bottom padding `32 + 112`. Each section is a **SectionLabel** (11/600, letter-spacing 1.4, uppercase, `textSecondary`, 18 high) above a **group**: a rounded panel (radius 16, `surface` at about 90% opacity so the backdrop reads faintly through it, 1 px hairline) whose children are plain rows, **sized to exactly the rows** (no dead strip at the bottom). Under a group, an optional hint (12, `textSecondary`, wraps, 8 above, 16 below). The page fades in once.

**Row types**
- **ToggleRow** (62 high, or 76 when the sub-line wraps to two lines): title (16/600), sub-line (12, `textSecondary`), a switch on the right (track 46 x 28, knob 22; on = `accent`, off = `surfaceElevated`; knob slides over `motion.fast`).
- **PickerRow** (62 high): title on the left, current value (`textSecondary`) and a chevron on the right; **the whole row is the hit box** (a `Pressable` filling the row; an inner touch area that gets no width from the layout was a real bug in the original: rows did not answer taps).

| Section | Row | Control and value | Sub-line / hint |
|---|---|---|---|
| CONTENT | Block mature content | toggle (default on) | "Uses IMDb's Sex & Nudity rating: hides anything rated moderate or higher." (the original copy said "mild", which was stale; the behaviour is moderate, see 12) |
| CONTENT | Autoplay next episode | toggle (default on) | "Starts the next episode when one ends." |
| PLAYBACK | Video quality | picker, value `Auto` / `2160p` … `240p` | group hint: "The player starts on the best picture this allows and never goes above it. Auto lets it pick for the connection." |
| LANGUAGES | Audio | picker, value `Auto` or language | group hint: "Streams play in your audio language whenever the source carries that track; the player's Audio menu switches on the fly." |
| LANGUAGES | Captions | picker, value `Off` or language | (same group) |
| RECOMMENDATIONS | Include anime | toggle (default off) | "Animation from Japan, China and Korea." |
| RECOMMENDATIONS | Minimum rating | picker, `7.0+` | |
| RECOMMENDATIONS | Markets | picker, `US, then UK` | |
| RECOMMENDATIONS | Ranking | picker, `Balanced` | |
| RECOMMENDATIONS | Genre variety | picker, `Up to 2 per genre` | group hint: "Applies to Discover and the Home suggestions. The defaults are the mix Swift shipped with." |
| RECOMMENDATIONS | (button) | **Restore default recommendations**: 48 high secondary pill | resets the five values, reloads Home and Discover |
| APPEARANCE | Animations | toggle (default on) | "Page fades, shelf reveals and the banner crossfade." |
| SYSTEM | Streaming sources | status row: `Ready · 11 providers` (the count enabled on **this platform**, 16.6), `Loading`, or `Unavailable`; tap opens nothing (the Engine Lab is a hidden entry, 16.6) | detail line shows the core build hash |
| SYSTEM | App updates | status row (20.3): `Up to date`, `Checking…`, `Downloading…`, `Restart to apply`, `New version available` | tap to check, apply, or install |
| (footer) | | centred "Swift · personal build" (12, `textSecondary`) plus the version and update id in a smaller line | |

**Picker sheet** (spring in, critically damped out; sheet outlives its open flag so closing animates). Only as tall as needed: header (title 17/700 + 30 X), hint (12, 40 high, `textSecondary`), then every option as `PickerRow`s (**height 50, label 16**, selected label in `accent`/600, selection fixed with a check or accent colour), plus the tab-bar clearance (`82 + safeBottom`) below the last row. A short list is a short sheet, not a fixed 70% of the screen. The list lives in a clipped scrolling frame so the last rows never run under the bottom edge. Tapping the page above the sheet closes it (only that strip is covered so a tap on the tab bar is not swallowed while it slides away).

Pickers and their contents:
- **Audio:** `Auto` (code `''`) then the 72 languages (29.2). **Captions:** `Off` (`''`) then the 72 languages.
- **Video quality:** `Auto` (0), `2160p`, `1440p`, `1080p`, `720p`, `480p`, `360p`, `240p`. Hint: "The highest picture the player starts with. Auto lets it pick for the connection; a cap keeps mobile data down."
- **Minimum rating:** `6.5+`, `7.0+`, `7.5+`, `8.0+`. Hint: "Titles rated below this are never recommended. 7.0+ is the Swift default."
- **Markets:** `US, then UK`, `US only`, `UK only`, `UK, then US`. Hint: "Which TMDb markets the shelves draw from. The first market wins near-ties."
- **Ranking:** `Balanced`, `Popular now`, `Newest first`. Hint: "Rating is always half the score. This splits the rest between popularity and how new a title is."
- **Genre variety:** `Up to 2 per genre`, `No cap`, `1 per genre`. Hint: "How many titles of one genre may sit near the top of a page."

**Effects (every setting must have an immediate, real effect):** block mature → reload Home and Discover; autoplay → read by the player at the end of an episode; animations → `settings.animations` collapses every duration to 0; audio → seeds `preferredAudio`; captions → seeds the caption selection for the next title; quality → seeds the player's cap; each recommendation value → saves and reloads Home and Discover (11 explains which re-rank from cache and which refetch). Every change is saved immediately (9).

**Platform notes for Settings.** (1) **Web only:** the System group also shows the persistence note from 9.3 and a "Copy diagnostics" action; the Block mature content row is not shown on the web, which has no filter (12). (2) **Android only:** the "App updates" row covers EAS Update and the GitHub APK check (20.3 to 20.4); on the web that row reads "Version <hash>" and a "Reload to update" action appears only when a new service worker is waiting (20.5). (3) The hidden **Engine Lab** (16.6) opens when the version line is tapped 7 times. (4) On `expanded+` with a mouse, pickers open as anchored popovers (25.3).

---

## 19. Images (`data/tmdb/images.ts`, `expo-image`)

- Sizes (compact layout; larger layouts in 25.4): poster `w342` (a 132 dp card at ~2.7x density needs ~360 px), backdrop `w780` (hero/detail), blur source `w300`, episode still `w300`. Never request `original`.
- Every `<Image>`: `contentFit="cover"`, `cachePolicy="memory-disk"`, a `surface` placeholder colour, `transition={0}` (the app's own `Reveal` handles the fade), `recyclingKey` = the card key in recycled lists, `priority="low"` for off-screen shelves, `"high"` for the hero and the visible Detail backdrop.
- Cards lay out at their final size **before** the image arrives so rows and grids never jump.
- Prefetch the next 6 posters of a shelf and the first 12 of the next Discover page with `Image.prefetch`, at most 6 in flight (a higher number only queues and makes grids arrive in clumps).
- Keep the in-memory footprint small (about 64 decoded images); rely on `expo-image`'s cache; clear nothing manually except on `AppState` memory warnings.
- The blurred page backdrop is built from the `w300` artwork (6.5); the previous one is kept only for the 700 ms dissolve, then released.
- Watched/eye badges and star icons are SVG, not bitmaps.

---

## 20. Updates: Android (EAS Update + GitHub APK) and web (deploy + service worker)

### 20.1 Android OTA with EAS Update: yes, it works with a sideloaded APK
`expo-updates` lives **inside the app**, so it does not care how the APK was installed. Any build that contains `expo-updates` and a matching `runtimeVersion`/channel checks **EAS Update** and downloads new **JavaScript and assets** over the air. That includes the **portable CinePro core**, which is just JS in the bundle (16.3), so provider fixes reach every installed phone without a new APK.

What OTA **can** change: all TypeScript/JS, styles, images, fonts, bundled assets, `core/out/swift-core.js`. What it **cannot** change: native code (Kotlin modules, `react-native-video`, Expo SDK versions, permissions, manifest, icon). Those need a **new APK** (20.4). The `runtimeVersion` fingerprint policy guarantees an OTA update is only delivered to installs whose native code matches.

**Cost (verify on https://expo.dev/pricing at setup time):** the EAS Free plan lists unlimited updates, **1,000 monthly active users** (a user who downloads at least one update in a month counts once) and **100 GiB** of bandwidth per month; free accounts do not incur overage charges. Ample for a personal app.

### 20.2 Setup
1. `npx expo install expo-updates`; `eas login`; `eas init`; `eas update:configure` (writes `updates.url` and `runtimeVersion`).
2. `app.config.ts`: `runtimeVersion: { policy: 'fingerprint' }`, `updates: { url: 'https://u.expo.dev/<projectId>', checkAutomatically: 'ON_LOAD', fallbackToCacheTimeout: 0 }`, channel per build profile (23.2). Two channels: `production` and `preview`.
3. Test OTA only on a **release** build.
4. Publish: `eas update --channel production --message "…"`. Roll back by republishing the previous update (`eas update:rollback`). Always test on `preview` first.
5. `expo-updates` falls back to the last good bundle when a new update fails to start; **verify with a deliberately broken update on `preview`** and record it.

### 20.3 In-app behaviour (`updates/otaUpdates.native.ts`, `useUpdateStatus.ts`)
- `ON_LOAD` downloads in the background on launch; the new bundle runs on the **next** launch.
- Also check on `AppState` → `active` (at most once per 6 h) and from the Settings row: `checkForUpdateAsync()` → `fetchUpdateAsync()`. State: `idle → checking → downloading → ready | upToDate | error`. **Never reload** while the player is open or a title is loading; offer **"Restart to apply"** (Settings and a small Home toast) calling `Updates.reloadAsync()`.
- Footer shows `Updates.updateId` (short), channel and created time. Wrap everything in try/catch; skip in `__DEV__`. An OTA failure must never affect the app.

### 20.4 New APK path: GitHub Releases (native changes, and the install button's Android flow)
The APKs live on **GitHub Releases** of `config.GITHUB_REPO` (`'OWNER/swift'`, set once; the agent writes a clearly marked placeholder and records it in `NOTES.md`).
- **Latest stable discovery (shared module `install/apkDownload.ts`, used by the web install button and the native updater):** `GET https://api.github.com/repos/<OWNER>/<REPO>/releases/latest` (this endpoint already excludes drafts and prereleases; the call is unauthenticated and CORS-enabled; limit 60 requests/hour/IP, so cache the parsed answer for 10 minutes in memory and `sessionStorage`/`kv`). Never hard-code a version or an asset URL.
- **Asset choice:** among `assets[]` keep names ending in `.apk` (never the source ZIP/TAR). If several remain, prefer the name containing `universal`, else `arm64-v8a`, else the largest. Use `browser_download_url`. Zero `.apk` assets → "no_apk_asset" error.
- **Native updater (`apkUpdater.native.ts`):** on launch and from the Settings row compare the release `tag_name` (`v1.4.0`) with `Application.nativeApplicationVersion` (semantic compare) or a `versionCode` published in the release body footer (`versionCode: 12`); if newer show **"New version available (1.4.0)"** and a one-time sheet with the release notes and an **Update** pill. Download with `FileSystem.createDownloadResumable` into the cache dir with a progress bar (resumable, handles the GitHub redirect), then install with `IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: await FileSystem.getContentUriAsync(uri), flags: 1, type: 'application/vnd.android.package-archive' })`. Needs `REQUEST_INSTALL_PACKAGES` and the user's one-time "Allow from this source"; if blocked, open `android.settings.MANAGE_UNKNOWN_APP_SOURCES` for `package:cc.swift` with one explanatory sentence. Do not load the APK into memory; Android enforces the package signature at install time (the real integrity check).
- **Signing:** every APK is signed with the **same key forever** (otherwise Android refuses in-place updates). Keep a backup; record its location (not the key) in `NOTES.md`.
- Never auto-install. Never block the app on an update. The web build never calls the native updater.

### 20.5 Web updates (`updates/swUpdate.web.ts`)
Deploying to Cloudflare Pages ships a new `index.html`, hashed assets and a new `sw.js` (its precache list and version are regenerated by `scripts/make-sw.mjs`). The browser installs the new service worker in the background; when it reaches `waiting`, the app shows a toast **"Update ready. Reload"**; tapping it posts `SKIP_WAITING`, then reloads on `controllerchange`. Never reload during playback; defer the toast until the player closes. Check for a new worker on `visibilitychange` (at most hourly) and on launch. Details in 27.5.

### 20.6 Release decision tree (put it in `README.md`)
Android, JS/asset/core change only → `eas update --channel production`. Android native change (new plugin, SDK/library bump, permission) → bump `version`/`versionCode`, build and **publish a GitHub Release with the APK** (28.4). Web change → push to the deploy branch (Cloudflare Pages builds and publishes). A change that touches both: do the release and the deploy in the same sitting; the web never depends on an Android release and vice versa.

---

## 21. Reliability and performance rules

### 21.1 Budgets (measure on a mid-range Android phone, release build)
| Metric | Target |
|---|---|
| Cold start to first painted Home (warm TMDb cache) | under 1.5 s; under 400 ms for the shell itself |
| Home from empty cache on a good connection | first shelf under 2.5 s |
| Scrolling Home / Discover | 60 fps, no dropped frames during a shelf fling |
| Tap Watch to first frame, warm sources | under 2.5 s; cold sources show the spinner and finish within the engine's budget |
| Memory (UI process) after browsing 5 pages | stable, no growth when revisiting pages |
| Release APK | under 100 MB (arm64-v8a) |
| JS bundle | no unused dependencies; check with `npx expo-doctor` and a bundle-size report |

### 21.2 Performance rules
- **Never re-render a list item without cause:** `React.memo` on cards and rows, stable `keyExtractor`, stable callbacks (`useCallback`) passed to lists, view-models created once per data change (not per render).
- Shelves: fixed item width, `getItemLayout`, `initialNumToRender` 5, `windowSize` 5, `removeClippedSubviews` on Android. Discover: `FlashList` with `estimatedItemSize` = real card height.
- All animation runs on the **UI thread** (Reanimated worklets / shared values): hero strip, tab capsule, sheets, seek bar glide, fades. No `setState` per frame. No `setInterval` that sets state every tick except the 1 s hero ticker (which sets a ref and only sets state when it advances).
- **One-shot animations stay one-shot.** A `Reveal`, page-enter, hero fade or sheet open must not re-arm on re-render (the original repainted at 60 fps forever because a timer kept re-setting an animated property).
- Defer non-critical work past first paint with `InteractionManager.runAfterInteractions`: prefetching, parental lookups for off-screen lists, cache eviction, update checks.
- Parsing/ranking for 100 titles must stay under ~8 ms; if a profile shows more, chunk it.
- Lists of watched/progress/saved are small; read them synchronously from MMKV, derive sets (`Set<string>` of keys) once per change, never per card.
- Hermes only. Turn off `console.*` in release (`babel-plugin-transform-remove-console` or a guarded logger).

### 21.3 Failure matrix (every row must be implemented and tested)
| Situation | Behaviour |
|---|---|
| No network at launch | Home paints from disk cache; inline note only if nothing is cached; Retry |
| TMDb 429/5xx | 2 retries with backoff, then the cached body (any age) or the inline error |
| One shelf fails, others succeed | show what arrived; no global error |
| IMDb lookup fails | titles kept ("unknown is not blocked"); no UI error |
| Engine not ready when Watch is tapped | spinner; wait up to 20 s; then error card with Back |
| A provider hangs or fails | per-provider timeout (8 s Android / 6 s web) and the circuit breaker (16.4); the other providers are unaffected |
| Source fails / stalls | next ranked source at the current position; error card only when all fail |
| App backgrounded while playing | pause, save position, release the player |
| Detail closed while loading | generation guard drops the result |
| Rapid tab/page switching | no stale writes, no duplicate pages (generation counters, `shown` set) |
| Corrupt MMKV JSON | that store resets to empty; the app continues; log once |
| OTA update crashes on start | expo-updates falls back; verify in a preview test |
| Keyboard open + Back | closes the keyboard first (system), then normal back order |

### 21.4 Logging
`util/log.ts`: `log.debug/info/warn/error(tag, msg)`; no-ops in release except `warn`/`error` to a small in-memory ring buffer (last 200 lines) that Settings can copy to the clipboard ("Copy diagnostics": app version, update id, engine status and bundle hash, last 200 log lines, **no tokens or keys**). Never log URLs of streams, the engine token or TMDb keys.

### 21.5 Security hygiene
Cleartext traffic is off everywhere (no local server exists); no `WebView`; no `eval`; no remote code except the JS bundle that ships in the APK/site or an EAS Update from the user's own project; `allowBackup=false`; the engine service is not exported; no credentials other than the TMDb ones (10.1) exist in the app.

### 21.3a Web and cross-platform failure rows
| Situation | Behaviour |
|---|---|
| A provider request is blocked by CORS in the browser | counted as "provider unavailable" (cost: at most the timeout); never an error toast; recorded for the Lab |
| Title has no browser-compatible source | player shows the explanatory card (16.2) with the Android download action; never an endless spinner |
| hls.js fatal error | one recovery attempt, then next ranked source at the current position |
| IndexedDB unavailable or full | in-memory fallback for the session, no crash, no error UI |
| Service worker update waiting | non-blocking "Update ready. Reload" toast, deferred during playback |
| GitHub API rate limited or offline (install button) | friendly message with Retry; page never navigates away |
| Browser tab hidden during playback (desktop) | keeps playing; progress saved on hidden |
| Window resized across a breakpoint | layout switches live without remounting or losing state |
| Offline PWA launch | shell and cached data paint; player explains it needs a connection |

---

## 22. Testing

### 22.1 Unit tests (jest, required before the phase that uses them is "done")
- `recommend`: all cases in section 11.
- `mature`: `severityOf`, `blocks`, batching into groups of 24, alias-to-id matching by position with a missing title, unknown-is-kept, unrated TTL (3 days), cache merge that changes nothing writes nothing (mock the network).
- `tmdb`: cache key independent of parameter order and dependent on page; stale disk bodies keep their real age; items without posters dropped; certification choice (US theatrical first); date formatting `31 Jul 2026`, bad dates → `''`; query year splitter (`snow bride 2013` yes, `2013` no, `Blade Runner 2049` → year 2049 only if it matches the rule and text remains; decide and record).
- `discoverParams`: every year index, decade ranges, floor never below the setting, ceiling omitted when a year is pinned.
- `languages.normalize`: `ita`→`it`, `eng`→`en`, `pt-BR`→`pt`, `"  DE  "`→`de`, `sqi`→`sq`, `zho`→`zh`, `''`→none; `codeForName('English')`.
- `player`: source ranking tuple with unknown codecs; audio preference order; seek guard; progress thresholds (90%, 3 s); quality steps (duplicates labelled `· S2`); controls auto-hide timer cancel on interaction.
- `envelope`: debounced writes coalesce, no-op writes skip, flush on background, corrupt input recovers.
- `engine runtime`: fan-out with a fake provider set: first batch emitted on the first suitable source plus the 700 ms grace, late batches appended, cancellation aborts pending providers, circuit breaker opens after 3 failures and closes after 5 minutes or a success, global budget respected.

### 22.2 Device checklist (run at the end of every phase; record results in `NOTES.md`)
Portrait only outside the player; rotating into the player and back keeps state; status-bar inset correct after leaving the player; keyboard opens on the Home search shortcut; Back order (menu → player → sheet → detail → exit); airplane mode at launch; block a provider host (airplane mode, then a hosts-file or router rule) and confirm playback falls back to the next source and time-to-play stays within budget; background the app during playback and confirm position saved; install an OTA update on `preview`; install a new APK over the old one (same key).

### 22.3 Visual parity pass
Compare every screen with the original app on the same device, side by side: spacing, radii, font weights, colours, animation timing. Any difference is a bug unless recorded in `NOTES.md` with a reason. Capture reference screenshots of Home, Discover (grid + filter sheet), Detail (About + Episodes), Settings (+ picker), Player (controls + a menu) before and after.

### 22.4 Web, PWA and cross-platform tests
- **Unit:** `install/detect` with a fixture table of real user-agent strings (iPhone Safari, iPhone Chrome, iPadOS-as-Mac, Android Chrome, Windows Edge, Windows Firefox, macOS Safari, installed standalone); `apkDownload` asset selection (several assets, only source archives, none) and error mapping with a mocked GitHub API (200, 403 rate limit, 404, offline); the `kv.web` wrapper against `fake-indexeddb` (hydrate, debounce, flush on hidden, quota failure fallback); the core shims (`createHash`, `createDecipheriv`, SubtleLite vectors for each audited algorithm); `normalize` ported functions; `useLayout` breakpoints and grid column maths; URL router mapping (7.6).
- **Playwright (`e2e/`, desktop Chromium, WebKit and a mobile-emulated Chromium):** Home/Discover/Detail/Settings render at 390x844, 820x1180, 1280x800, 1920x1080 with no horizontal overflow and the right navigation; keyboard-only run through a shelf; deep links; filter popover vs sheet; the Install button across emulated UAs (iOS popup appears; Android flow requests the GitHub API and triggers a download event; desktop Chromium receives `beforeinstallprompt`); manifest and service-worker checks (installable criteria, offline shell, no interception of Range/media requests); the player with a local test HLS and MP4 served from the test server (controls, seek, speed, captions, keyboard shortcuts, fullscreen toggle); the "no browser-compatible source" card.
- **Manual device matrix:** iPhone Safari and installed PWA, iPad Safari and installed PWA, Android Chrome (APK download then install), Windows Edge and Chrome (install, standalone window), macOS Safari and Chrome, Firefox. Record results per row in `NOTES.md`.
- **Provider matrix (16.6):** run `scripts/provider-matrix.mjs` and the in-app Engine Lab on a real Android phone and in real desktop and mobile browsers. **A green build proves nothing about providers: test actual discovery and playback on each platform** and confirm the web build makes **no request to any host of ours** (only TMDb, IMDb, GitHub, providers/stream hosts, the static origin). Add a Playwright assertion that fails on any request to an unexpected origin.

---

## 23. Build and release

### 23.1 `package.json` scripts
```json
{ "start": "expo start --dev-client", "android": "expo run:android", "android:release": "expo run:android --variant release",
  "prebuild": "expo prebuild --platform android", "typecheck": "tsc --noEmit",
  "lint": "eslint .", "test": "jest", "doctor": "expo-doctor",
  "update:preview": "eas update --channel preview", "update:prod": "eas update --channel production" }
```

### 23.2 `eas.json`
```json
{
  "cli": { "version": ">= 16.0.0", "appVersionSource": "remote" },
  "build": {
    "development": { "developmentClient": true, "distribution": "internal", "android": { "buildType": "apk" }, "channel": "development" },
    "preview":     { "distribution": "internal", "android": { "buildType": "apk" }, "channel": "preview" },
    "production":  { "distribution": "internal", "android": { "buildType": "apk" }, "channel": "production", "autoIncrement": true }
  }
}
```
Verify the CLI version and `appVersionSource` semantics against current docs. `buildType: "apk"` is what makes a directly installable file (not an AAB). If EAS Build does not fit (the engine pipeline needs `git`, `npm` and network at build time), build locally with `npx expo prebuild` + `./gradlew assembleRelease` using the same plugins and sign with the same keystore; OTA works identically for locally built APKs as long as `expo-updates` is configured.

### 23.3 `app.config.ts` plugins (order matters; record any change)
`expo-build-properties` (minSdk 26, compileSdk/targetSdk per SDK default), `expo-updates`, `expo-font`, `react-native-edge-to-edge` or the SDK's built-in equivalent (verify), `the signing config plugin (28.4), the plugins in `plugins/`, and the config plugins that `react-native-video`, `react-native-mmkv` and `expo-screen-orientation` require (read each README).

### 23.4 Release procedure (record the commands in `README.md`)
1. `npm run typecheck && npm run lint && npm test`.
2. Native change? bump `android.versionCode`/`version`; build with `eas build -p android --profile production` (or the local equivalent); publish a GitHub Release with the APK assets (28.4).
3. JS/engine-only change? `npm run update:preview`, test on the user's own device on the `preview` build, then `npm run update:prod`.
4. Record a `NOTES.md` entry: date, what changed, update id or versionCode, measured sizes.

### 23.5 Web build additions
Scripts: `"web": "expo start --web"`, `"export:web": "expo export --platform web && node scripts/make-sw.mjs"`, `"core": "node core/build.mjs"`, `"core:check": "node core/build.mjs --check && jest core"`, `"e2e": "playwright test"`, `"matrix": "node scripts/provider-matrix.mjs"`. Web config plugins and assets: see 27.6 and 28.1. `metro.config.js` must resolve `.web.ts(x)`/`.native.ts(x)` and must never bundle `hls.js` for native (it is only reached through the dynamic import in `hls-loader.web.ts`). Release procedure additions: web = push (28.1); Android = tag (28.4); engine/provider change = `npm run core`, run the matrix, update the allowlist, then ship both.

---

## 24. Build phases (do them in order; each ends with its acceptance list and a commit)

**Phase 0: Scaffold and the engine feasibility spike (do not skip; it decides the engine plan).** `create-expo-app` (TypeScript) with Android and web targets, the stack (3), strict TS, lint, jest, folder layout (4), `NOTES.md`, `README.md`, `reference/` with the original repo. Then the **spike** (16): (a) `npm run core`: vendor, audit, shim and bundle CinePro's provider layer; (b) run the bundle in **Hermes on a real Android phone** (polyfills, SubtleLite, per-provider timings for 3 known TMDb ids, header behaviour of RN `fetch`); (c) run it in **desktop and mobile browsers** from a deployed Cloudflare preview and in headless Chromium, classifying every failure (CORS, forbidden header, mixed content); (d) prove `react-native-video` applies `source.headers` to HLS manifests and segments, and plays a header-gated HLS source without any proxy; (e) check CORS from a browser for TMDb and IMDb's GraphQL endpoint; (f) measure SubtleLite cost. *Accept:* `core/out/matrix.*.json` committed, `providers.allowlist.json` filled from measurements, the engine plan (A/B1/B2, 16.8) recorded as a decision with the numbers, a dev build boots on a device, `npx expo start --web` boots in a browser.

**Phase 1: Shell, design system, platform adapters (6, 7, 25).** Tokens, `layout.ts`/`useLayout`/`useInputMode`, icons, Backdrop, TabBar, SideNav, Sheet, Popover, Pill, RoundButton, Toast, Reveal, nav store, back handling, History API sync, insets and orientation adapters, ErrorBoundary, the `public/` PWA skeleton. Three empty pages switch with the right navigation per breakpoint. *Accept:* compact web equals the reference app's phone UI; layouts switch live at 600/1024/1440; browser Back/Forward and deep links work; Android Back order stub.

**Phase 2: Data layer (8 to 12, 9.3).** `kv` adapters (MMKV and IndexedDB), envelopes, TMDb client with cache/retry/gates, mapping, `recommend`, `mature` (with the web degradation). *Accept:* unit tests for 9 to 12 pass; debug screen prints a ranked Home list with the filter on/off on Android **and** web; offline fallback proven on both.

**Phase 3: Home (13, 25.3).** Hero (gesture pager + desktop card with chevrons), shelves with chevron paging, Continue Watching, Your Saved, loading/error, backdrop dissolve, header cluster (Install placeholder + Search). *Accept:* F10 to F16 on all breakpoints; no per-frame re-render; diagonal swipes never move shelf and page together.

**Phase 4: Detail (15, 25.3).** Header, pills, tabs, seasons/episodes, toast, save, open/close animation, desktop two-column. *Accept:* F30 to F37 (prefetch stubbed until Phase 7).

**Phase 5: Discover (14, 25.3).** Field, debounce, filter sheet and desktop popover, ranked default view, filtered view, search, adaptive endless grid. *Accept:* F20 to F25; generation guard proven by rapid typing; auto-load fills a short page; column maths verified at each breakpoint.

**Phase 6: Settings (18).** All rows, pickers (sheet/popover), effects wired, web notes, version-tap Lab entry. *Accept:* F50 to F54.

**Phase 7: Engine runtime (16.3 to 16.7).** Production build pipeline, shims, `swiftFetch`, runtime fan-out with first-batch emit, normalisation port with tests, capability gating, Engine Lab, prefetch. *Accept:* on Android and on web, a real title returns ranked sources through the Lab; first batch arrives without waiting for slow providers; cancellation proven; web shows the "no browser-compatible source" state when applicable; **no request to any non-allowed origin**.

**Phase 8: Player (17, 26).** `PlayerAdapter` interface, Android adapter (react-native-video), web adapter (`<video>` + hls.js/native HLS), shared session and controls, captions, menus, added controls (speed, previous, volume), desktop layout, keyboard and mouse. *Accept:* F40 to F49 on a real Android device and in Chrome, Edge, Firefox, Safari (macOS and iOS/iPadOS); controls identical in design across them; overlays visible above the picture; header gating verified on Android; fullscreen behaviour per browser documented.

**Phase 9: Installation and PWA (27).** `install/` module, InstallButton in the Home header, iOS popup, Windows prompt, Android APK flow via GitHub API, manifest, icons, `index.html`, hand-written service worker, offline shell. *Accept:* the behaviour table in 27.8 on real devices; installable per Lighthouse/Chrome criteria; no navigation away from the site when the APK download starts.

**Phase 10: Updates (20).** EAS Update on Android with channels, in-app status and apply flow, GitHub APK updater, web SW update toast. *Accept:* an OTA with a visible text change reaches a `preview` build; a provider change shipped as OTA changes behaviour; a newer APK installs over the old one; a new web deploy prompts the reload toast.

**Phase 11: Deployment and CI (28).** Cloudflare Pages project, `_headers`/`_redirects`, CSP verified against the real app, Playwright e2e in CI, release workflow for APKs. *Accept:* `https://swift.pages.dev` (or the real origin) serves the PWA; a tag produces a GitHub Release with APK assets; `/releases/latest` returns it.

**Phase 12: Polish and hardening.** Visual parity pass at all breakpoints (22.3, 25.7), failure matrix (21.3 and 21.3a), performance budgets (21.1), accessibility (roles, labels, focus management, keyboard, reduced motion), README, final measurements in `NOTES.md`. *Accept:* the full feature inventory (2) is ticked; every budget measured and recorded; every limitation documented honestly.

---

## 25. Responsive layout, input and shared UI across platforms

**Principle:** one visual identity (tokens, components, icons, motion) everywhere; layouts adapt to the window. A phone-sized window (Android or web) is **identical to the reference app**. Larger windows get purpose-designed layouts, never a stretched phone UI.

### 25.1 Breakpoints (`theme/layout.ts`)
Measured on the **window** width in CSS px / dp (not the device), live (a desktop window resize updates the layout without remounting):
| Name | Width | Typical devices | Navigation | Gutter | Shelf card | Hero height | Max content |
|---|---|---|---|---|---|---|---|
| `compact` | < 600 | phones (any orientation) | floating pill tab bar (6.4) | 16 | 132 x 246 | 384 | none |
| `medium` | 600 to 1023 | tablets, iPad portrait, small windows | left rail, 80 wide | 24 | 148 x 270 | 440 | none |
| `expanded` | 1024 to 1439 | iPad landscape, laptops | left sidebar, 232 wide | 32 | 168 x 304 | 520 | 1280 |
| `large` | >= 1440 | desktops, big monitors | left sidebar, 232 wide | 40 | 184 x 328 | 560 | 1600 |

`useLayout()` returns `{ bp, isCompact, gutter, shelfCardW, shelfCardH, heroH, maxContent, columns, navWidth, inputMode, safe }`. Cards keep the 2:3 artwork ratio and the same text rows at every size; only widths change. Content is centred when the window is wider than `maxContent`; the blurred backdrop still fills the whole window.
**Orientation (Android):** phones stay portrait (reference behaviour, 7.3); tablets (smallest width >= 600 dp) may rotate freely, and the layout follows the breakpoints. The player is landscape-pinned on phones and free on tablets.

### 25.2 Navigation per breakpoint
- **compact:** the floating pill `TabBar` exactly as specified (6.4), identical on Android and web.
- **medium and above:** `ui/SideNav.tsx`, a solid `#0F0F13` panel (1 px right hairline) from top to bottom. Rail (80): brand glyph, then icon over a 10 px label like the tab bar. Sidebar (232): "Swift" wordmark (22/700) at top, three items (icon 22 + 15/600 label, height 44, radius 14), active item has the `#FFFFFF14` capsule and a white icon, hover `#FFFFFF0D`, focus ring (25.5). Bottom area: version text (11, `textSecondary`). No floating bar, no bottom fade gradient.
- **Detail is a window-level page above the navigation; the Player covers everything.** The sidebar (or tab bar) stays mounted and laid out underneath Detail and is simply covered by the opaque page, so the shell never re-lays out: closing Detail fades it away over an already-correct navigation, with no resize frame. Detail's own content is centred in the window width.

### 25.3 Page layouts
**Home.** Header row: "Swift" (34/700) left; right cluster `[Install?][Search]` (46 round buttons, gap 12; Install exists on web only and only when applicable, 27.5). Hero: `compact` = reference (card width = window minus gutters, 5 slides, swipe). `medium+`: a **single wide card** of the content width (max 1280), height per table, left-aligned text block (max width 560: FEATURED label, title 40/700 on expanded, meta, overview 3 lines, Watch Now pill), pager dots bottom-right, and on mouse devices two round chevron buttons (44) appear on hover at the card's edges; swipe still works on touch; auto-rotate, backdrop dissolve and `fade` unchanged. Shelves: card size per table, heading 20/700 (22 on `expanded+`), gutter per table; on mouse devices round chevron page buttons (48, `surfaceElevated` at 90%) fade in at both ends on shelf hover and page by ~80% of the visible width (shift + wheel and trackpad scrolling also work; the horizontal scrollbar is hidden).
**Discover.** `compact` = reference. `medium+`: title left; search field max width 640 aligned with the grid; the filter button opens a **popover** (360 wide, anchored under the button, same five groups, 3-column pills, Reset / Show results footer) on pointer-fine devices at `expanded+`, and the usual spring sheet on touch. Grid columns = `clamp(2, floor((contentWidth - 2*gutter + gap) / (minCard + gap)), 8)` with `minCard` 150 (compact: fixed 2 columns), gap 12 (16 on `expanded+`); card ratio unchanged. Auto-load rules (14.2) unchanged.
**Detail.** `compact` = reference. `medium`: header 520 high, side padding 24, tabs and rows full width. `expanded+`: backdrop header 560 with the same gradient; below it a two-column layout inside a 1120 max width: **left column (320)** sticky: 2:3 poster (radius 20), Play and Save pills stacked, rating card; **right column**: title (36/700), meta row with certification chip, overview (15, line length <= 70 characters), tabs, tab content. Episodes: season chips wrap; episode rows become a **2-column grid** of the same 78 high rows (still 104 x 62). Back button remains top-left (40).
**Settings.** A centred column max 720 wide with the same groups; on `expanded+` pickers open as an anchored **popover** under the row (width 320, same option rows, height-limited and scrolling) on pointer-fine devices; sheet otherwise.
**Player.** The same controls (17.11 and 26); desktop variant described in 26.5. Menus are popovers anchored above their buttons on pointer-fine devices and bottom sheets on touch.
**Toasts, error cards, loading text:** unchanged at every size; toasts are centred in the content area.

### 25.4 Image sizes by layout
Posters: `w342` up to 168 dp wide cards, `w500` for 184 dp and for the Detail poster; backdrops `w780` (compact/medium), `w1280` (`expanded+` hero and Detail header); blur source stays `w300`. Never `original`.

### 25.5 Input: touch, mouse and keyboard (`theme/useInputMode.ts`)
- `inputMode` = `mouse` when `matchMedia('(hover: hover) and (pointer: fine)')` matches (web), else `touch`. Android is always `touch` unless a pointer device connects (ignore). Layout decisions use `inputMode`; touch targets stay >= 44 px everywhere.
- **Hover** (mouse only): cards lift (scale 1.03, shadow, 160 ms), buttons lighten one step, shelf chevrons appear, the hero pauses auto-rotate while hovered. `cursor: 'pointer'` on every interactive element (web style only).
- **Focus:** a 2 px `accent` ring with 2 px offset, only for keyboard focus (`:focus-visible`), on every interactive element. Logical Tab order: navigation, header actions, hero, shelves in order, cards. `Enter`/`Space` activate. Within a shelf use a roving tabindex: `Left/Right` move between cards, `Up/Down` move to the neighbouring shelf. `/` opens Discover and focuses search; `Esc` closes the topmost popover/sheet/Detail/Player (same order as 7.1).
- Text selection is disabled on chrome (`userSelect: 'none'`) and enabled on overviews. Press feedback stays (opacity 0.7) on touch and mouse down.
- Every control has an accessible role, name and state (`accessibilityRole`/`aria-*`); sheets and popovers trap focus and return it on close.

### 25.6 Safe areas and the browser viewport (web)
- `index.html` viewport: `width=device-width, initial-scale=1, viewport-fit=cover` (do **not** disable user zoom). Use `100dvh` for full-height layouts; the root has `overscroll-behavior: none`, `-webkit-tap-highlight-color: transparent`, `touch-action: manipulation`, `-webkit-text-size-adjust: 100%`; text inputs use font size >= 16 px (prevents iOS zoom-on-focus).
- `useInsets.web`: read `env(safe-area-inset-top|right|bottom|left)` once per resize/orientation change through a hidden measuring element and feed the same `safeTop/Bottom/Left/Right` values the native build uses, so every component's math (6.2) is shared. In an installed iOS PWA with `black-translucent` status bar the top inset is real; in a plain tab it is 0.
- The floating tab bar uses `safeBottom + 20` exactly as on Android; on iOS Safari's collapsing toolbar, listen to `visualViewport` resize and keep the bar above it.

### 25.7 Consistency rules and checks
Same tokens, same components, same icons, same motion constants on every platform. If a component needs a different structure per breakpoint, it takes `bp` as a prop and branches **inside** the component. Capture Playwright screenshots at 390x844, 820x1180, 1280x800 and 1920x1080 for Home, Discover (+ filters), Detail (About and Episodes), Settings and the Player, and compare with the reference app's phone screenshots (compact) and with each other.

---

## 26. Web video player (`src/player/adapter.web.tsx`, `pages/player/*`)

### 26.1 One player interface, two adapters
```ts
interface PlayerAdapter {
  load(src: { uri: string; type: 'hls'|'mp4'|'dash'|'mkv'; headers?: Record<string,string>; startMs: number }): void;
  play(): void; pause(): void; seek(ms: number): void;
  setRate(r: number): void; setVolume(v: number): void; setMuted(m: boolean): void;
  setResize(mode: 'fit'|'crop'|'stretch'): void;
  selectAudio(id: string): void; selectText(id: string | null): void; selectQuality(cap: number | 'auto'): void;
  destroy(): void;
  on(e: 'ready'|'progress'|'buffering'|'ended'|'error'|'firstFrame'|'tracks', cb: (p: any) => void): () => void;
}
```
`usePlayerSession` (17), the controls, captions, menus and shortcuts depend **only** on this interface. `adapter.native.tsx` drives `react-native-video` through props (17.4); `adapter.web.tsx` drives an HTML `<video>`. Session logic (source ranking, fallback, resume, progress, audio preference, autoplay) is shared and identical.

### 26.2 Web adapter behaviour
- Element: `<video playsinline webkit-playsinline preload="auto">`, no `controls`, `object-fit` = `contain | cover | fill` for fit/crop/stretch. **No `crossorigin` attribute** on the native-playback path (it allows opaque cross-origin playback); it is only implied for `hls.js` loads, which need CORS.
- **Engine choice:** `mp4` → set `src`. `hls`: if the browser plays HLS natively (`video.canPlayType('application/vnd.apple.mpegurl')`, i.e. Safari on macOS, iOS and iPadOS) **use native HLS** (battery, AirPlay, system integration); otherwise `await import('hls.js')` and use it when `Hls.isSupported()`; else fail the source. hls.js is never part of the Android bundle.
- hls.js config (verify option names): `enableWorker: true`, `lowLatencyMode: false`, `maxBufferLength: 45`, `maxMaxBufferLength: 60`, `backBufferLength: 60`, `startPosition`, `capLevelToPlayerSize: false`, `renderTextTracksNatively: false`, fragment/manifest retry policies of 2 retries with backoff. **No `xhrSetup` header tricks** (browsers ignore forbidden headers); `source.headers` is not applicable on web (16.5).
- **Errors:** hls.js `ERROR` fatal network → `startLoad()` once; fatal media → `recoverMediaError()` once; otherwise report `error` so the session moves to the next ranked source at the current position. `video.error` codes map the same way. **Stall guards** are the same as native: no first frame in 7.5 s, or buffering longer than 15 s, fails the source.
- **Seeking and progress:** `timeupdate` is too coarse; poll `currentTime` every 250 ms while playing. The same seek rules as 17.8/17.11 apply (drag preview, one seek on release, ignore stale ticks).
- **Audio tracks:** hls.js `audioTracks` / `audioTrack`; Safari native `video.audioTracks` (`enabled`). **Text tracks:** captions are drawn by the shared `Captions` component (white text, thin black edge, no plate). Cues come from (a) the provider's side-loaded VTT, fetched and parsed by `webvtt.ts` (needs CORS; if it is blocked the track is silently omitted from the menu), (b) in-stream tracks via hls.js `subtitleTrackChange`/`cuechange` with native rendering off. No `<track>` element rendering.
- **Quality:** hls.js `levels` and `autoLevelCapping`/`currentLevel`; native Safari HLS offers **Auto only** (the Quality menu shows just Auto).
- **Speed:** `playbackRate` with `preservesPitch`. **Volume/mute:** `volume`/`muted`; on iOS volume is read-only, so the volume control is hidden there (mute only).
- **Codecs:** rank and filter with `video.canPlayType` / `MediaSource.isTypeSupported` (replaces `swift-codecs`). `mkv` and `dash` sources are not offered on web. A source whose only audio codec the browser cannot decode ranks last.
- **Autoplay policy:** playback starts from the Watch tap (a user gesture). A deep link to `/watch/...` shows a large play button first.
- **Fullscreen:** desktop and Android Chrome: `container.requestFullscreen()` (then `screen.orientation.lock('landscape')` in try/catch); iPadOS: element fullscreen on the container when available; **iPhone Safari tabs have no element fullscreen** (only `video.webkitEnterFullscreen`, which would replace the custom controls). So on iPhone the player fills the viewport with a fixed `100dvh` container (and is truly full-screen in the installed PWA); never call `webkitEnterFullscreen`. Esc and the system Back exit fullscreen.
- **Media Session API:** metadata (title, poster), actions `play`, `pause`, `seekbackward`, `seekforward`, `previoustrack`, `nexttrack`, `seekto`, plus position state. **Wake Lock:** `navigator.wakeLock.request('screen')` while playing, re-requested on `visibilitychange`.
- **Visibility:** do not auto-pause when the tab is hidden on desktop (people background video); save progress on `visibilitychange: hidden` and `pagehide`. In an installed iOS PWA or when the browser suspends the tab, resume cleanly.
- `<meta name="referrer" content="no-referrer">` is set globally (27.6) so stream hosts that reject foreign Referers see none.

### 26.3 Controls added on **both** platforms (to meet the player feature list; same style as the existing ones)
- **Playback speed** menu: `0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x`, button shows the current rate (`1x`, 13/600 in a 44 circle). Android: `rate` prop.
- **Previous episode** button (when a previous episode exists in the season), mirrored from Next; `PlayerTarget` gains `prev?: PlayerTarget[]` built by Detail alongside `next`.
- **Volume:** a slider with a mute button on **desktop web** (and Android tablets with a pointer is out of scope); Android phones and touch web rely on system/device volume and show no volume control.
- **Player settings:** on `expanded+` with a mouse, one **gear** button opens a popover with rows Speed, Quality, Audio, Subtitles (each opens its list); on touch layouts the individual buttons stay as in the reference.
- Everything else (lock, picture size, Next, auto-hide, resume, progress) is unchanged. Lock is touch-only (hidden with a mouse).

### 26.4 Keyboard and mouse (desktop; ignored while a text field or open menu has focus)
`Space`/`K` play-pause, `Left/Right` -/+10 s (`Shift` = 30 s), `Up/Down` volume +/-5%, `M` mute, `F` fullscreen, `C` toggle the last used subtitle language, `N` next, `P` previous, `<`/`>` speed down/up, `Esc` closes menu, then exits fullscreen, then closes the player. A brief centred feedback pill shows the result (`+10 s`, `Volume 60%`, `1.5x`). Mouse: click on the picture toggles play/pause, **double-click toggles fullscreen**, moving the mouse shows controls and they hide after **3 s** of stillness (cursor hidden with them), hovering the seek bar shows a time tooltip, wheel over the volume slider changes volume.

### 26.5 Desktop control layout (`pointer: fine`, `expanded+`)
Single bottom bar (gradient scrim, side padding 24): seek bar full width (4 px, 6 px on hover; thumb appears on hover) above one row: left `[play] [-10] [+10] [volume] time`; right `[previous] [next] [speed] [subtitles] [audio] [quality] [aspect] [gear?] [fullscreen]`. Top bar: Back + title as on touch. Touch and compact layouts use the reference layout (17.11). The same components (`Controls`, `SeekBar`, `Captions`, `PlayerMenus`) render both; only arrangement and sizes differ by `bp` and `inputMode`.

### 26.6 Browser matrix to support and test
Chrome, Edge and Firefox (desktop and Windows PWA, via hls.js), Safari on macOS (native HLS), Safari on iOS and iPadOS (native HLS, installed PWA and tab), Chrome on Android (hls.js). Record per browser: HLS path used, codecs OK, fullscreen mode, captions OK, quality menu, known limits, in `NOTES.md`.

---

## 27. Installation and PWA (`src/install/`, `public/`)

### 27.1 One module owns all platform detection and install behaviour
No component checks the user agent. `install/detect.ts` (pure, unit-tested with UA fixtures) returns:
```ts
type PlatformInfo = { runtime: 'native-android' | 'web'; os: 'ios'|'android'|'windows'|'mac'|'linux'|'other'; browser: 'safari'|'chrome'|'edge'|'firefox'|'samsung'|'other'; standalone: boolean; iosVariant?: 'iphone'|'ipad' };
type InstallKind = 'ios-instructions' | 'pwa-prompt' | 'android-apk' | 'manual-instructions' | 'none';
type InstallState = 'available' | 'instructions' | 'resolving' | 'downloading' | 'started' | 'installed' | 'unavailable' | 'error';
interface InstallApi { kind: InstallKind; state: InstallState; error?: 'offline'|'rate_limited'|'no_release'|'no_apk_asset'|'download_blocked'|'unknown'; version?: string; sizeMb?: number; start(): Promise<void>; dismiss(): void }
```
Rules: **native Android build: `kind = 'none'`** (the app is installed; its update row is in Settings). iOS/iPadOS detection includes iPadOS reporting as Mac (`/Macintosh/` with `navigator.maxTouchPoints > 1`). `standalone` = `matchMedia('(display-mode: standalone)').matches || navigator.standalone === true`. Mapping on the web: iOS → `ios-instructions` (or `none` when standalone); Android → `android-apk`; Windows (and any Chromium desktop) → `pwa-prompt` when `beforeinstallprompt` was captured, `none` when standalone, else `manual-instructions`; Safari/Firefox desktop → `manual-instructions`; everything else → `manual-instructions` or `none` with a sensible message. `useInstall()` exposes the state to `InstallButton` and the dialogs.

### 27.2 iOS and iPadOS: instructions popup (`IosInstructions.tsx`)
Shown when the Install button is pressed on iOS/iPadOS and the app is not already standalone. Dialog: bottom sheet on `compact`, centred 420 dialog otherwise, same surfaces as other sheets. Content (all visuals drawn with RN views and SVG from the design tokens, no bitmaps):
- Title **"Install Swift"**, sub-line "Add Swift to your Home Screen for a full-screen, app-like experience."
- **Step 1, "Tap the Share button"** with a mini Safari toolbar illustration containing the Share icon (a square with an arrow pointing up), highlighted with an accent ring. iPhone shows the toolbar at the bottom; iPad shows it at the top-right. For Chrome/Firefox/Edge on iOS (iOS 16.4+) the caption says "Tap the Share button in the toolbar".
- **Step 2, "Scroll down and tap Add to Home Screen"** with a mock list row (plus-in-square icon + the label) highlighted.
- **Step 3, "Tap Add"** with a mock "Add" button at the top right.
- Footer note: "Swift opens like a normal app. Your progress and settings stay on this device. Installed apps also keep their data more reliably than browser tabs."
- A **Got it** primary pill and an X. Never pretend a prompt exists; never auto-open it.
When already standalone, the button is hidden and no instructions are shown.

### 27.3 Android browsers: download the latest APK, stay on the site
On press: state `resolving` (the button shows its spinner) → call the shared `apkDownload.latest()` (20.4: GitHub `releases/latest`, first suitable `.apk` asset, cached 10 min) → state `downloading` → trigger the download of `browser_download_url` with a programmatic anchor click (`<a href download>`; never `target=_blank`, never `location.href`, so the page stays) → state `started`. Show a small dialog/toast: "**Download started** (Swift 1.4.0, 82 MB). When it finishes, open the file and allow installs from this browser if Android asks." Android cannot silently install; say so. Errors map to messages: offline "You're offline. Connect and try again."; rate limit "GitHub is limiting requests. Try again in a few minutes."; no release "No release is published yet."; no APK "The latest release has no APK file."; blocked/other "The download couldn't start." with a visible **Download** link inside the dialog (the same asset URL, opened as a download, not the GitHub page) and a Retry. The state returns to `available` after 8 s. Dynamic lookup only, no hard-coded version or URL.

### 27.4 Windows and Chromium desktop: native PWA prompt
Capture `beforeinstallprompt` as early as possible with an **external** script (`/install-capture.js`, referenced from `index.html`, so the CSP stays strict): `e.preventDefault(); window.__swiftInstall = e;` and `appinstalled` sets `window.__swiftInstalled = true`. The button press calls `deferredPrompt.prompt()`, awaits `userChoice`: accepted → `installed` (also on `appinstalled`); dismissed → `available` again (the event is single-use: after use, switch to `manual-instructions`: "Use the browser menu, then Install Swift"). If the event never fired (already installed, criteria unmet, unsupported browser), press shows a short explanation dialog rather than doing nothing. Use `navigator.getInstalledRelatedApps()` as an optional extra signal when available.

### 27.5 The Install button (`ui/InstallButton.tsx`)
Icon-only **46 round** button, same style as the search button, placed in the Home header **immediately left of the search button** (gap 12). Glyph: a download tray (24 viewBox, stroke 1.9, round caps): `M12 4 V14 M7.5 10 L12 14.5 L16.5 10 M5 19 H19`. States: spinner while `resolving`/`downloading`; a brief check mark (1.2 s) on `started`/`installed`; hidden when `kind === 'none'` or the app is installed. `accessibilityLabel="Install Swift"`, `title` tooltip on web, never any visible text. It never renders on the native Android app.

### 27.6 PWA assets
`public/manifest.webmanifest`:
```json
{ "id": "/", "name": "Swift", "short_name": "Swift", "description": "Movies and TV, beautifully simple.",
  "start_url": "/?source=pwa", "scope": "/", "display": "standalone", "display_override": ["standalone", "minimal-ui"],
  "orientation": "any", "background_color": "#0A0A0C", "theme_color": "#0A0A0C", "categories": ["entertainment", "video"],
  "icons": [ {"src":"/icons/icon-192.png","sizes":"192x192","type":"image/png","purpose":"any"},
             {"src":"/icons/icon-512.png","sizes":"512x512","type":"image/png","purpose":"any"},
             {"src":"/icons/maskable-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"} ],
  "shortcuts": [ {"name":"Discover","url":"/discover"} ], "prefer_related_applications": false }
```
`public/index.html` (template; verify Expo's current web template mechanism): `<meta name="viewport" ...viewport-fit=cover>`, `<meta name="theme-color" content="#0A0A0C">`, `<meta name="color-scheme" content="dark">`, `<meta name="referrer" content="no-referrer">`, `<link rel="manifest" href="/manifest.webmanifest">`, `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">`, `<meta name="apple-mobile-web-app-capable" content="yes">`, `<meta name="mobile-web-app-capable" content="yes">`, `<meta name="apple-mobile-web-app-title" content="Swift">`, `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`, `<script src="/install-capture.js">`, the `#root` mount, body background `#0A0A0C` (no white flash). Icons: generate 192, 512, maskable 512 (safe zone 80%), 180 apple-touch, favicon from the app icon; optional iOS splash images are skipped (the dark background covers launch).

### 27.7 Service worker (`public/sw.js`, hand-written, no Workbox)
`scripts/make-sw.mjs` runs after the export: it scans `dist/`, injects the precache list (`index.html`, `offline.html`, icons, hashed JS/CSS/font files) and a build hash into `sw.js`.
- **install:** precache the shell; **activate:** delete old caches, `clients.claim()`. Updates wait (`waiting`) until the app posts `SKIP_WAITING` (20.5).
- **Fetch:** navigations are network-first with a 3 s timeout, falling back to the cached `index.html` (SPA) and finally `offline.html`; same-origin hashed static files are cache-first; `image.tmdb.org` images are stale-while-revalidate in a capped cache (about 300 entries, oldest purged; opaque responses allowed).
- **Never intercept:** any request with a `Range` header, any media destination (`video`, `audio`), `.m3u8/.ts/.m4s/.mp4/.vtt` URLs, and every cross-origin non-image request (TMDb API JSON, IMDb, GitHub, provider hosts). The app's own IndexedDB cache handles data offline; the service worker handles only the shell and images.
- Register only in production on `https:` (or `localhost`), after `load`. Offline: the shell loads, TMDb data paints from IndexedDB, a small "You're offline" note appears, the player explains it needs a connection.
- Safari/iOS: service workers work in tabs and installed PWAs; storage may be evicted for unused sites (9.3).

### 27.8 Behaviour summary
| Visitor | Install button does | Result |
|---|---|---|
| iPhone/iPad Safari (or iOS Chrome/Firefox/Edge) | opens the instructions popup | user adds to Home Screen manually |
| Installed iOS PWA | button hidden | nothing to install |
| Windows + Edge/Chrome | native install prompt | standalone window |
| Windows + other browser | explanation dialog | manual steps |
| Android browser | resolves latest release, starts APK download, stays on page | user opens APK and approves install |
| Native Android app | button not rendered | updates via Settings (20.4) |
| Anything else | explanation or hidden | graceful |

---

## 28. Web deployment (Cloudflare Pages) and release automation

### 28.1 Cloudflare Pages
Static hosting only. Project name `swift` → `https://swift.pages.dev` (if the name is taken, Cloudflare appends a suffix; record the real origin in `src/config.ts` as `WEB_ORIGIN` and in `README.md`). Settings: framework preset **None**, build command `npm ci && npx expo export --platform web`, build output directory `dist`, `NODE_VERSION` set to a current LTS (22). The core bundle is committed (`core/out/`), so a build never rebuilds it; `npm run core:verify` checks it offline. The service-worker step (`scripts/make-sw.mjs`) arrives with Phase 9. **No `functions/` directory, no Workers, no Pages Functions, no KV/D1**: the site is files only. Every branch/PR gets a preview URL; use previews to test PWA install on real iPhones (HTTPS is required there). The optional web gateway (16.9) is a **separate** Node origin on Oracle, never a Pages Function; if it is not configured, the site is still complete and honest.
`app.config.ts`: `web: { bundler: 'metro', output: 'single', favicon, name: 'Swift', shortName: 'Swift', backgroundColor: '#0A0A0C', themeColor: '#0A0A0C' }` (verify keys). The export must not need a Node server at runtime.

### 28.2 `public/_redirects` and `public/_headers`
```
/_redirects:   /*  /index.html  200
/_headers:
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://image.tmdb.org; media-src 'self' blob: https:; connect-src 'self' https:; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'
/_expo/static/*
  Cache-Control: public, max-age=31536000, immutable
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/sw.js
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/manifest.webmanifest
  Cache-Control: no-cache
  Content-Type: application/manifest+json
```
`connect-src` and `media-src` must stay broad (`https:`) because provider and stream hosts are dynamic; verify the CSP with the real app and tighten only what is provably safe (no inline scripts exist: the install-capture script is a file). `Referrer-Policy: no-referrer` also keeps provider and CDN requests free of a Swift referrer.

### 28.3 Config and secrets
No server secrets exist for the static site. Build-time values (`GITHUB_REPO`, `WEB_ORIGIN`, optional TMDb overrides) come from `app.config.ts` `extra` or `src/config.ts`. Nothing sensitive is committed except what the user asked to include (10.1). The optional gateway (16.9) is the one component with a secret: `GATEWAY_TOKEN_SECRET` lives only in `/etc/swift-gateway/gateway.env` on the server, is generated by the install script, and is never bundled into the app or committed. The app knows only the gateway's public origin.

### 28.4 Android release automation (GitHub Actions, optional but recommended; `.github/workflows/release.yml`)
Trigger: push of a tag `v*.*.*`. Steps: checkout; `actions/setup-node` (22); `actions/setup-java` (17); `npm ci`; `npm run core:check` (audit and tests); `npx expo prebuild --platform android` (fresh generation in CI; `android/` is **gitignored**, CNG); restore the keystore from secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) and pass them to Gradle through a signing **config plugin** that reads environment variables; `./gradlew assembleRelease` (ABI splits: `arm64-v8a` and a `universal` APK); rename to `swift-<version>-arm64-v8a.apk` / `swift-<version>-universal.apk`; `gh release create <tag> --generate-notes <apks>` as a **stable** (non-prerelease) release so `/releases/latest` finds it (use `--prerelease` for betas, which `/releases/latest` ignores). Alternative without CI: `eas build --platform android --profile production`, download the APK, `gh release create` by hand.
**Prebuild discipline:** all native configuration lives in config plugins (`plugins/`) so it survives regeneration; never hand-edit `android/`; do not run `expo prebuild --clean` casually (it discards generated native state, which is fine under CNG as long as every change is in a plugin, but run it only after committing plugin edits and note it in `NOTES.md`).

### 28.5 Local development
Android: `npx expo run:android` (development build, hot reload). Web: `npx expo start --web`. Production web preview: `npx expo export --platform web && npx serve dist -s` (service worker and install behaviour need `https` or `localhost`). Tests: `npm test`, `npm run e2e` (Playwright). Engine: `npm run core` (rebuild the portable core), `node scripts/provider-matrix.mjs`.

### 28.6 Independence
The web deploys on every push to the deploy branch with no APK involved. Android ships APKs through GitHub Releases and OTA through EAS Update with no web deploy involved. Neither pipeline is a dependency of the other.

---

## 29. Appendices

### 29.1 UI strings (exact)
Home: `Swift`, `FEATURED`, `Watch Now`, `Continue Watching`, `Your Saved`, `Suggested Movies`, `Suggested TV Shows`, `Loading your catalogue…`, `Retry`. Discover: `Discover`, `Search movies and shows`, `Filters`, `Reset`, `Show results`, `See more..`, `See less..`, `Nothing matches these filters.`, `No results for “<q>”.`. Detail: `Play`, `Save`, `Saved`, `About`, `Episodes`, `Genres`, `Released`, `TMDb rating`, `Not rated yet`, `Saved to Watch Later`, `Removed from Watch Later`, `This season has no episodes yet`. Player: `Subtitles`, `Audio language`, `Quality`, `Next`, `Buffering`, `Back`, `Off`, `Auto`. Tabs: `Home`, `Discover`, `Settings`. Install: `Install Swift`, `Got it`, `Download started`, `Update ready. Reload`, `You're offline`. Player additions: `Speed`, `Previous`, `Volume`. Settings: see 18. Badges: `Movie`, `Show`. Empty value: `—`.

### 29.2 Languages (Settings pickers; code, name; English and Italian lead because every source resolved carries Italian audio first and English is the preferred default; the rest follow in English-name order)
`en` English, `it` Italian, `af` Afrikaans, `sq` Albanian, `ar` Arabic, `hy` Armenian, `az` Azerbaijani, `eu` Basque, `be` Belarusian, `bn` Bengali, `bs` Bosnian, `bg` Bulgarian, `my` Burmese, `ca` Catalan, `zh` Chinese, `hr` Croatian, `cs` Czech, `da` Danish, `nl` Dutch, `et` Estonian, `fil` Filipino, `fi` Finnish, `fr` French, `gl` Galician, `ka` Georgian, `de` German, `el` Greek, `gu` Gujarati, `he` Hebrew, `hi` Hindi, `hu` Hungarian, `is` Icelandic, `id` Indonesian, `ga` Irish, `ja` Japanese, `kn` Kannada, `kk` Kazakh, `km` Khmer, `ko` Korean, `ky` Kyrgyz, `lo` Lao, `lv` Latvian, `lt` Lithuanian, `mk` Macedonian, `ms` Malay, `ml` Malayalam, `mr` Marathi, `mn` Mongolian, `ne` Nepali, `no` Norwegian, `fa` Persian, `pl` Polish, `pt` Portuguese, `pa` Punjabi, `ro` Romanian, `ru` Russian, `sr` Serbian, `sk` Slovak, `sl` Slovenian, `es` Spanish, `sw` Swahili, `sv` Swedish, `ta` Tamil, `te` Telugu, `th` Thai, `tr` Turkish, `uk` Ukrainian, `ur` Urdu, `uz` Uzbek, `vi` Vietnamese, `cy` Welsh, `zu` Zulu

`languages.normalize(code)`: trim, take the part before `-` or `_`, lowercase, map three-letter ISO 639-2 codes to two-letter codes (`eng`→`en`, `ita`→`it`, `afr`→`af`, `sqi`/`alb`→`sq`, `ara`→`ar`, `hye`/`arm`→`hy`, `eus`/`baq`→`eu`, `mya`/`bur`→`my`, `zho`/`chi`→`zh`, `ces`/`cze`→`cs`, `nld`/`dut`→`nl`, `fra`/`fre`→`fr`, `deu`/`ger`→`de`, `ell`/`gre`→`el`, `fas`/`per`→`fa`, `isl`/`ice`→`is`, `kat`/`geo`→`ka`, `mkd`/`mac`→`mk`, `msa`/`may`→`ms`, `ron`/`rum`→`ro`, `slk`/`slo`→`sk`, `bod`/`tib`→`bo`, `cym`/`wel`→`cy`, and every other three-letter code to its ISO 639-1 equivalent), keep unknown codes lowercased rather than dropping them (a stream may use a code the list has never heard of and the menu must still offer it), return none for empty. `displayName(code)` = the list name, else the code uppercased. `codeForName('English')` = `en` (subtitle labels often carry only a name). Write a table-driven test over the full ISO 639-2 set you include.

### 29.3 Small additions the agent may make without asking
Diagnostics copy button (21.4); haptic-free press feedback; accessibility labels; a "Clear image cache" row under System; pull-to-refresh on Home; remembering Discover filters across launches; a subtle skeleton for shelves **only** if it does not change layout. Anything that changes the look of an existing screen is **not** allowed.

### 29.4 Constants (single source: `src/constants.ts`)
`HERO_COUNT 5`, `ROW_LIMIT 14`, `PAGE_ITEMS 50` (TMDb pages of 20, 3 per screen page), `COLUMNS 2`, `MIN_VOTES 150`, `TOP_RATED_VOTES 300`, `VOTE_PRIOR 250`, `MEAN_RATING 6.8`, `GENRE_CAP 2`, `HOME_MARKET_BONUS 0.02`, `TRENDING_BONUS 0.03`, `WATCHED_FRACTION 0.90`, `MIN_RESUME_MS 3000`, `PROGRESS_SAVE_MS 5000`, `SEARCH_DEBOUNCE_MS 320`, `HERO_QUIET_S 7`, `SKIP_MS 10000`, `CONTROLS_HIDE_MS 4000`, `FIRST_FRAME_MS 7500`, `REBUFFER_STALL_MS 15000`, `SOURCE_PROBE_MS 450`, `PROVIDER_TIMEOUT_MS 8000 (web 6000)`, `RESOLVE_BUDGET_MS 12000`, `FIRST_BATCH_GRACE_MS 700`, `PROVIDER_CONCURRENCY 8`, `CIRCUIT_BREAK 3 failures / 5 min`, `LIST_TTL 30 min`, `DETAIL_TTL 24 h`, `EXTERNAL_TTL 30 d`, `UNRATED_TTL 3 d`, `MATURE_CONCURRENCY 24`, `IMDB_BATCH 24`, `CACHE_ENTRIES 600`, `MEMORY_BODIES 96`, buffer `8000/45000/700/1500 ms`, motion `160/260/420 ms` (backdrop dissolve 700 ms, hero slide 320 ms).

### 29.5 Pitfalls the original already paid for (do not repeat)
1. Re-arming an animated property from a timer repaints forever: one-shot animations only.
2. Safe-area insets read as 0 for a few frames after leaving a rotated window: re-read, settle for ~600 ms.
3. A sheet that does not swallow touches opens the card behind it.
4. A soft keyboard that stays after Enter: dismiss explicitly.
5. An IME that re-selects the composing word looks like the field highlighting text: draw no selection while editing.
6. The placeholder must not render over freshly typed text: show it only when empty and unfocused.
7. A season chip must carry the real season **number**, not an index (specials come first).
8. TMDb ids collide across movie and tv: always key by kind.
9. `SENSOR`/`UNSPECIFIED` orientation re-enables rotation on other screens: pin portrait explicitly.
10. A swipe must not also tap: tell them apart by distance (12 px swipe, 16 px tap).
11. Do not cap resolution in Auto: it hides the higher renditions from the Quality menu.
12. An empty source list is usually transient: never cache it.
13. Providers can return JPEG storyboards as HLS, mislabeled qualities and dubs: that is why the engine verifies; never trust a provider's claim in the UI either.
14. A Google-Drive-style link that ignores `Range` cannot seek; the engine filters these, and the player must still tolerate a stalled seek by falling back.
15. Browsers cannot set `Referer`/`Origin`/`Cookie`/`User-Agent` and cannot read cross-origin responses without CORS: never design a feature that assumes they can; measure providers per platform (16.6).
16. `beforeinstallprompt` fires before React mounts: capture it in an external script, not in a component.
17. iPadOS reports itself as a Mac: detect it with `maxTouchPoints`.
18. A GitHub asset link must be triggered as a download from an anchor, never by navigating the page, or the user leaves the site.
19. `100vh` is wrong on mobile browsers: use `100dvh` and the safe-area insets.
20. A service worker that touches Range or media requests breaks seeking: bypass them (27.7).

### 29.6 `NOTES.md` seed
Create it in Phase 0 with: decision log (`D1…`), measurements table (cold start, APK size, resolve times), verified-API log (each library prop/API checked against docs with the version), known limitations, signing-key location (not the key), and the release log (23.4).

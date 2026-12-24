# Releasing Swift

What exists in this repository and what each step needs. Swift is a personal,
sideloaded Android app plus a static web build — not a Play Store app
(`architecture.md` 1.2), so "store metadata" here means the release-page listing
in [`store/listing.md`](../store/listing.md).

## What is in the repo

| File | Purpose |
|---|---|
| `eas.json` | `development`, `preview` and `production` build profiles (APKs, internal distribution, one update channel per profile) |
| `app.config.ts` | `version`, `android.package: cc.swift`, plugins; native folders are generated |
| `store/listing.md` | Release-page copy: title, description, category, permission notes |
| `docs/privacy.md` | Privacy policy linked from the listing and the app's README |
| `.github/workflows/ci.yml` | Format, types, lint, tests and the web export on every push and PR |

Not in the repo: an EAS project id, a keystore, or any signed artifact. Both are
deliberately outside version control (`.gitignore` excludes `*.jks`, `*.p8`,
`*.p12`, `*.key`, `*.mobileprovision`).

## One-time setup

```bash
npx eas-cli login                       # an Expo account
npx eas-cli init                        # writes extra.eas.projectId into app.config.ts
```

`eas.json` sets `appVersionSource: "remote"`, so EAS is the source of truth for
`versionCode`; the `production` profile bumps it automatically on every build.
Without `eas init` every command below stops with "project not configured" —
that is the expected state of a fresh clone.

## Android

```bash
npx eas-cli build --platform android --profile preview      # internal test APK
npx eas-cli build --platform android --profile production   # release APK, versionCode + 1
```

The first build creates the Android keystore on EAS and keeps it there; later
builds reuse it, which is what makes an APK update over the previous install
work. Download the APK from the build page and attach it to a GitHub Release
(`gh release create v<version> <apk> --generate-notes`), or submit it yourself —
Swift has no store listing to submit to.

Building locally instead (no Expo account) uses the same profiles' output shape:

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

That needs a keystore of your own and `ANDROID_KEYSTORE_*` pointing at it; the
Gradle signing config is the one `architecture.md` 28.4 describes. Nothing in
this repo signs a build for you.

## Web

```bash
npm run export:web
```

`dist/web/` is a static site (single-page output). It is gitignored, so a
deploy always builds it. The export also runs `scripts/make-sw.mjs`, which
injects the precache list and build hash into `public/sw.js`, so the deployed
worker is complete. The export is built for the `/Swift-Rewrite/` base path
(`experiments.baseUrl` in `app.config.ts`); for a root-served local preview use
`SWIFT_BASE_URL= npm run export:web && npx serve dist/web -s`.

GitHub Pages (repo Settings → Pages → **GitHub Actions**; site at
`https://safhaat.github.io/Swift-Rewrite/`):

- `.github/workflows/deploy-pages.yml` runs on every push to `master`:
  `npm run export:web`, copies `index.html` → `404.html` (GitHub Pages has
  no SPA fallback config; the 404 copy is what boots deep links), uploads
  `dist/web` as the Pages artifact and deploys it.
- No `_headers`/`_redirects` support exists there: the CSP lives in a
  `<meta>` tag in `public/index.html` (frame-ancestors and friends are not
  enforceable — accepted deviation, see `architecture.md` §28.2), and
  hashed assets are immutable by filename alone.
- Troubleshooting a failed deploy: read the Actions run log first; a
  Workers-era `wrangler.jsonc`/`_redirects` splat must not come back
  (Workers rejected it as an infinite loop, 100324, 2026-12-24).

## Before any release

```bash
npm run format:check && npx tsc --noEmit && npx expo lint && npx jest --coverage
npm run export:web
```

CI runs the same five commands on every push and pull request. Bump `version` in
`app.config.ts` for a web release; for Android, `production` bumps the code for
you.

## Over-the-air updates (Phase 10)

`expo-updates` is configured (`runtimeVersion: fingerprint`, EAS Update URL in
`app.config.ts`, project `cc570c64-…`). What shipped:

- JS/asset/core-only change → `eas update --channel production` (test on
  `preview` first). The in-app Settings row ("App updates") checks, downloads
  and offers **Restart to apply**; it never reloads over the player.
- Native change → new signed APK on a GitHub Release (see Android above). The
  app compares the latest release tag with its own version and offers the
  download + system installer from the same row. Every APK must be signed
  with the same key (`swift-release.jks`, outside git — see `NOTES.md` §21).
- Web change → new deploy; the service worker waits and the app's
  "Update ready — tap to reload" banner applies it after playback.

Locally built APKs carry the `production` update channel
(`updates.requestHeaders`); build a preview-channel APK for OTA testing with
`SWIFT_UPDATE_CHANNEL=preview npx expo prebuild -p android` before
`assembleRelease`. `eas update` in SDK 58 needs `--environment`:
`npx eas-cli@latest update --channel preview --environment preview --message "…"`.

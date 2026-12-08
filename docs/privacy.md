# Swift — privacy policy

Swift is a personal, sideloaded movie and TV browser. It has no server of its
own, no accounts and no telemetry. This page describes exactly what leaves the
device and what is kept on it.

Effective: 2026-12-04.

## What the app stores on your device

Everything Swift remembers is stored locally — MMKV in the Android app, IndexedDB
in the browser. Nothing is uploaded to us, because there is nowhere to upload it.

| What | Why | Where |
|---|---|---|
| Settings (quality, languages, recommendations, animations; the maturity filter on Android) | Keep your choices between launches | `settings` |
| Continue Watching progress | Resume where you stopped | `progress` |
| Your Saved | The watch-later list | `watch_later` |
| Watched episodes | The eye badge and the "already watched" filter | `watched` |
| IMDb parental-guide ratings (Android only) | Avoid repeating a mature-content lookup | `parental` |
| TMDb responses (lists, details, IMDb ids) | Paint offline and avoid refetching | `tmdb:*`, `imdbid:*` |

Clearing the app's storage (Android: Settings → Apps → Swift → Storage → Clear
data; web: clear site data) deletes all of it. There is no other copy.

## What the app sends over the network

Swift talks only to the services that serve the data it shows:

- **TMDb** (`api.themoviedb.org`) — catalogue lists, details, episodes, external
  ids. Requests carry the bundled read token and the search text you type.
- **IMDb** (`api.graphql.imdb.com`) — the Sex & Nudity rating from a title's
  parents guide. Sent as TMDb's IMDb id only, never your input. Browsers usually
  cannot reach this endpoint; the app then falls back to TMDb's certification
  limit and makes no further attempts.
- **Stream providers and their CDNs** — only when you press Play, and only to
  resolve and play the sources for the title you chose.
- **GitHub** (`api.github.com`) — only when the app checks for a newer release.

These services receive the request itself (including your IP address, as any web
request does) and are governed by their own policies. Swift sends no identifiers,
no usage events and no crash reports.

This product uses the TMDb API but is not endorsed or certified by TMDb.

## What is not collected

No account, name, e-mail or phone number. No analytics, advertising, attribution
or crash-reporting SDK. No location, contacts, calendar, camera, microphone or
health data. No advertising identifier. The app asks for no Android permission
beyond network access.

## Children

Swift is not directed at children and has no age gate. The Android app has a
"Block mature content" setting (on by default) that uses IMDb's parents guide to
hide anything rated moderate or higher for sex and nudity. **The web build has no
such filter** — IMDb's endpoint refuses browsers and TMDb's certification limit
was too coarse — so it lists the whole catalogue. The setting limits what the app
lists; it does not rate the streams themselves.

## Changes

Any change to this policy is committed to this repository with the app it
describes; the effective date above changes with it.

## Contact

Open an issue at <https://github.com/OznayLeaf/Swift-Rewrite/issues>.

# Swift — release listing

Copy for the GitHub Release page (and any future sideload catalogue). Swift is
not published on Google Play, so there is no Play Console listing to fill in.

| Field          | Value                                                               |
| -------------- | ------------------------------------------------------------------- |
| Name           | Swift                                                               |
| Package        | `cc.swift`                                                          |
| Version        | `1.0.0` (`app.config.ts`)                                           |
| Category       | Entertainment                                                       |
| Price          | Free, no ads, no purchases                                          |
| Requires       | Android 8.0+ (API 26), ~30 MB                                       |
| Privacy policy | [`docs/privacy.md`](../docs/privacy.md)                             |
| Source         | <https://github.com/OznayLeaf/Swift-Rewrite>                        |
| Screenshots    | `docs/screenshots/{home,discover,detail,settings}.png` (780 × 1688) |

## Short description (80 characters max)

```
Browse films and shows, ranked on your device. No account, no tracking.
```

## Full description

```
Swift is a personal movie and TV browser for Android and the web.

Browse what is popular in your markets, search the whole TMDb catalogue, and
filter by genre, year and rating. Home ranks a featured pager and two suggestion
shelves on the device; a detail page carries the artwork, the certification, the
overview and every season and episode.

Nothing runs on a server of ours: catalogue data comes straight from TMDb,
stream sources are resolved locally by the bundled engine, and the Android app can
hide mature titles with IMDb's parents guide (the web build has no such filter, so
it lists everything).

- Featured pager with swipe and auto-advance
- Discover: search, five filter groups, endless ranked grid
- Detail: seasons, episodes, watched state, watch-later
- Settings: quality, audio/captions, recommendation tuning, and the maturity
  filter on Android
- No account, no analytics, no advertising, no in-app purchases
- Works offline from its own cache once loaded

Your progress and preferences stay on your device. Slides, screenshots and the
source are in the repository.
```

## Permissions

| Permission             | Why                                                    |
| ---------------------- | ------------------------------------------------------ |
| `INTERNET`             | TMDb, IMDb, stream providers, the GitHub release check |
| `ACCESS_NETWORK_STATE` | Choose and report the connection the player uses       |

No storage, location, camera, microphone, contacts or advertising permissions.

## Screens to show on the release page

1. Home — featured pager and suggestion shelves
2. Discover — search and the ranked grid
3. Detail — artwork header and the About/Episodes tabs
4. Settings — playback and recommendation rows (plus content maturity on Android)

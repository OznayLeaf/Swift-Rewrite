# The bundled core

`core/out/swift-core.js` is the production build of the portable stream engine:
CinePro's audited providers plus Swift's own reference adapters, bundled as one
platform-neutral ESM file (architecture.md 16.3). It is **committed** so that
building the app — locally, in CI, or on a host with no network — never has to
rebuild it.

## What it is pinned to

`core/out/providers.manifest.json` records the inputs of the build that produced
the committed bundle:

| Field | Meaning |
|---|---|
| `cinepro` | the upstream commit `core/build.mjs` vendors (`CINEPRO_COMMIT`) |
| `framework` | the `@omss/framework` version the audit and bundle were built against |
| `providers` | every provider in the bundle, with its base URL, supported kinds and status |
| `deadAdapters` | reference adapters left out, with the evidence for each |

## Rebuilding

```bash
npm run core          # node core/build.mjs
npm run core:verify   # node core/verify.mjs
```

A rebuild is the one step that needs the network: `core/build.mjs` clones the
pinned CinePro commit into `core/.vendor/core` (gitignored, ~100 MB with its
`node_modules`) and runs its audit. Delete that directory to force a fresh
clone; the pin is checked, so a checkout at another commit fails the build
instead of silently shipping it.

`core/verify.mjs` is the offline half of reproducibility: it fails when the
committed bundle, its manifest and the pin in `build.mjs` disagree, when the
bundle lost its exports, or when it carries a source map.

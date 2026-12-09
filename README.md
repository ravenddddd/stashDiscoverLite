# stashDiscoverLite

A fork of [stashDiscover](https://github.com/k6cc/stash-jav-tools/tree/main/stashDiscover),
from k6cc's `stash-jav-tools` monorepo.

It finds scenes on your configured stash-box instances that your library does
not own yet: a **Discover** tab on performer and studio pages, and a **Discover**
page for new releases from the performers you follow and what is trending.
Scenes can be browsed, saved to the library, and searched for download sources
through Jackett.

## This fork

- **Its own plugin ID**, `stashDiscoverLite`. It does not read or write the
  upstream plugin's settings, localStorage keys, routes or DOM classes, so both
  can be installed at once. Removing the upstream plugin later loses nothing
  this one uses.
- **Rebuilt for maintainability.** The upstream sources are two 5,000+ line
  JavaScript files joined by a shared `window` namespace. This fork moved them
  to TypeScript modules bundled by esbuild, with a test suite behind them. The
  untouched upstream copies remain in git history (the fork's first commit) and
  in the upstream repository itself.
- **A narrower asset mapping.** Only `assets/` is served publicly at
  `/plugin/stashDiscoverLite/assets/`; the upstream manifest mapped the whole
  plugin directory, which published its Python sources.
- **Four interface languages.** English, Simplified Chinese, Traditional
  Chinese and Japanese live in `src/messages/`. Code asks for a message key, so
  a missing translation falls back per message rather than switching the whole
  UI; new modules cannot use the old inline pair helper.
- **stash-box only.** ThePornDB is not supported. Its list endpoint answers
  `200` with `scenes: null`, and the REST adapter upstream wrote around that is
  gone; a TPDB source configured in Stash is ignored with a console warning.

Licensed under the **GNU Affero General Public License v3**: the UI under
`src/native/` is derived from Stash, which is AGPL-3.0. The original
stashDiscover MIT licence and copyright notice are kept in `LICENSE-MIT`;
see `NOTICE` for the provenance.

## Installation

This repository is private and is not published to a public plugin source. Build
it and install the packaged zip through Stash's plugin manager, or serve a local
index and install from that:

```bash
pnpm build
# dist/ is the plugin directory; zip its contents **flat**, with a manifest
# whose version matches the index entry's.
```

The manifest's `exec` entry runs the plugin's server-side task with Python. The
official Stash Docker image does not include Python; the plugin needs a Python 3
interpreter available to the Stash process for Jackett search and downloader
push to work. Everything else runs in the browser.

Decisions — ignored scenes and performers, followed performers, read marks and
the Discover page's preferences — are kept on the Stash host in the plugin's own
SQLite database at `<pluginDir>/data/sdl.sqlite3`, so they survive a private
window or a cleared browser. Persisting them is what the Python entry point
buys: without a Python interpreter they fall back to browser `localStorage`,
which keeps the plugin usable but loses them in a private window. That fallback
is a compatibility path and is scheduled for removal. The database is not
Stash's own and Stash never reads it; the layout is documented in
[doc/schema.md](doc/schema.md).

## Development

```bash
pnpm install
python -m pip install -r requirements-dev.txt   # ruff, for `pnpm lint:py`
pnpm test        # lint, format check, typecheck, build, unit tests, Python lint and tests
```

The end-to-end tests need a real instance with this plugin installed:

```bash
cp .env.example .env   # fill in STASH_URL; add STASH_API_KEY if the instance has a password
pnpm test:e2e
```

They use the system Edge (`channel: "msedge"`). When the instance has a
password, its API key is sent as Stash's `ApiKey` header; an instance with no
password needs nothing. They are read-only.

The behavioural specs mock GraphQL at the network layer, so they exercise the
real Stash UI against synthetic data and never write to the library. The harness
and the rules for extending it are described in
[tests/NOTES.md](tests/NOTES.md). To try a local build on an instance without
publishing, run `pnpm dev:install` (see `tools/dev-install.config.json`).

`dist/` is assembled from three kinds of source: the manifest and the Python
entry point at the repository root, the `backend/` package they import, and the
bundle built from `src/`. The output layout follows the upstream plugin's.

### The Python backend

Stash runs `stashDiscoverLite.py` once per `runPluginOperation` call: one
JSON fragment in, one JSON line out, then the process exits. The backend is
therefore a stdlib package rather than a service:

| | |
|---|---|
| `backend/main.py` | mode dispatch; the only module that writes the result line |
| `backend/ops/` | one module per mode; returns a value or raises `PluginError` |
| `backend/services/` | Jackett, qBittorrent, r18, image downloads (network only) |
| `backend/store/` | the plugin's SQLite catalog and decisions (SQL only) |

`tests/python/test_store_contract.py` replays a scripted session against the
store and compares every response with a fixture recorded before the package
split; re-record with `python tests/python/test_store_contract.py --record
<old sdr_store.py>` if the wire shape is meant to change.

### Source layout

`src/` is organised by feature first, layer second:

| | |
|---|---|
| `src/features/discover/` | the standalone Discover page's shell: `page.tsx`, its datasets, address and entry |
| `src/features/core/` | the page runtime every Discover surface reads: state, actions, dataset base, source switch |
| `src/features/discover-tab/` | everything only the injected Discover tab uses: `route.ts`, `controller.ts`, `data/`, `state/`, `ui/` |
| `src/native/` | verbatim (licence-compatible) copies of Stash's own components |
| `src/ui/` | primitives more than one feature renders (`react.ts`, `icons.ts`) |
| `src/lib/`, `src/api/`, `src/config/`, `src/stores/`, `src/sync/` | cross-feature infrastructure |
| `src/data/` | data helpers more than one feature reads |

The rule: if only one feature uses a module it lives under that feature; it
moves up a level when a second feature needs it, and into `features/core`
when it is the Discover page's runtime that the surfaces share (and thus may
still read `features/filter`). `src/main.ts` is only the entry point (it calls
`installPlugin`); the wiring lives in `src/init.ts` and the code it installs
lives in the modules above.

Imports that leave their folder use the `@/` alias (`@/lib/i18n` is
`src/lib/i18n`), configured in `tsconfig.json` (`paths`), `build.mjs`
(esbuild `alias`) and `vitest.config.ts`. Same-folder imports stay relative;
`src/native/` keeps relative paths so it stays close to the upstream copies.

## Credits

`stashDiscover` is k6cc's work: https://github.com/k6cc/stash-jav-tools

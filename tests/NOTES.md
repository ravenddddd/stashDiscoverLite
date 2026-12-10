# Tests

What runs, what it needs, and what it must never do.

## Task → command

| I want to… | Run |
|---|---|
| Check everything that does not need a Stash | `pnpm test` |
| Check that decisions live in the store, not the browser | `python -m unittest tests.python.test_store` |
| Run one unit file | `pnpm exec vitest run tests/unit/i18n.test.ts` |
| See how much of the moved code is covered | `pnpm test:coverage` |
| Run the Python tests only | `pnpm test:py` |
| Run the plugin-load smoke | `pnpm test:e2e` |
| Try the plugin in the test instance | `pnpm dev:install` / `pnpm dev:uninstall` |

## Layers

| Layer | Tool | Needs | Covers |
|---|---|---|---|
| unit | Vitest | nothing | pure logic: locale, dates, parsing, storage, retry |
| artifacts | Vitest | a build | manifest, bundles, CSS, naming, version |
| Python | unittest | Python | Torznab parsing, URL completion, IDs |
| e2e | Playwright | a Stash with the plugin installed | the bundle loads and reports its version |

`pnpm test` runs everything except the smoke. The publishing workflow runs it,
so it must never require a server.

Coverage is measured over `src/lib`, `src/api`, `src/config`, `src/stores` and
`src/data` — the modules that were moved out of the upstream bundle one area
at a time. `pnpm test:coverage` fails below the thresholds in
`vitest.config.ts`.

## The E2E smoke

`tests/e2e/smoke.spec.ts` is the only spec: it opens Stash's root and waits
for the plugin's version on `documentElement`. It answers one question the
unit tests cannot — does Stash load this plugin at all — and is read-only:
no fixtures, no store seeding, no writes to the instance.

## Hard constraints

1. **No writes.** A spec must not create or change anything on the instance.
2. **No real data.** Do not record a live response and commit it; take the
   shape, lose the values.
3. **No live instance addresses.** `STASH_URL` comes from `.env`; the config
   has no default so nothing machine-specific can leak into a commit.

# Tests

How to run each kind of test, and what it needs.

## Common tasks

| Task | Command |
|---|---|
| Check everything that does not need a Stash | `pnpm test` |
| Run one unit file | `pnpm exec vitest run tests/unit/i18n.test.ts` |
| Measure test coverage | `pnpm test:coverage` |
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

## The E2E smoke

`tests/e2e/smoke.spec.ts` is the baseline spec. It opens Stash's root and waits
for the plugin's version on `documentElement`. It is read-only; new specs can
be added beside it.

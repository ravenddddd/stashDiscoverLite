# Tests

What runs, what it needs, and what it must never do. The task → command table
is the entry point; the notes below it explain the E2E harness.

## Task → command

| I want to… | Run |
|---|---|
| Check everything that does not need a Stash | `pnpm test` |
| Check that decisions survive an empty browser | `pnpm exec playwright test tests/e2e/specs/store-persists.spec.ts` |
| Run one unit file | `pnpm exec vitest run tests/unit/i18n.test.ts` |
| See how much of the moved code is covered | `pnpm test:coverage` |
| Run the Python tests only | `pnpm test:py` |
| Run the browser tests | `pnpm test:e2e` |
| Run one browser spec | `pnpm exec playwright test tests/e2e/specs/scene-modal.spec.ts` |
| Watch a spec while changing it | `pnpm exec playwright test tests/e2e/specs --headed` |
| Try the plugin in the test instance | `pnpm dev:install` / `pnpm dev:uninstall` |

## Layers

| Layer | Tool | Needs | Covers |
|---|---|---|---|
| unit | Vitest | nothing | pure logic: locale, dates, parsing, storage, retry |
| artifacts | Vitest | a build | manifest, bundles, CSS, naming, version |
| Python | unittest | Python | Torznab parsing, URL completion, IDs |
| e2e | Playwright | a Stash with the plugin installed | real React host, real DOM, real CSS |

`pnpm test` runs everything except E2E. The publishing workflow runs it, so it
must never require a server.

Coverage is measured over `src/lib`, `src/api`, `src/config`, `src/stores` and
`src/data` — the code that has been moved out of `src/main.ts`. The legacy
bundle is excluded so the number describes the new modules rather than
upstream's code. `pnpm test:coverage` fails below the thresholds in
`vitest.config.ts`.

## The E2E harness

- `graphql-router.ts` intercepts every `**/graphql` request in the page and
  answers from `fixtures/`. Local queries and stash-box queries are told apart
  by host.
- The plugin's own queries are anonymous, so dispatch is **operation name
  first** (`Configuration`, `FindPerformer`, `FindScenes` come from Stash's UI)
  and **query content second** (`findScenes(` etc. come from the plugin).
- Anything unrecognised falls through to the real Stash. It is a read, and it
  keeps the host app working without this repo knowing its query surface.
- `realBox: true` lets stash-box requests reach the real sources. Use it while
  authoring a fixture; never in a committed spec.

## Hard constraints

1. **No writes.** The fixtures contain no mutations. A test that needs to check
   a write must not create anything in the library — either assert the request
   was sent or add a request-level assertion.
2. **No real data.** Fixtures are synthetic. Do not record a live response and
   commit it; take the shape, lose the values.
3. **No live instance addresses.** `STASH_URL` comes from `.env`; the config has
   no default so nothing machine-specific can leak into a commit.
4. **Unknown operations go to the real Stash** — that is deliberate, but it
   means a test must not depend on the library being empty or non-empty. Assert
   only what the fixtures control.

## Adding an operation

1. Put the response in `fixtures/`.
2. Add a branch to `localResponse` or `boxResponse`.
3. Prefer an operation-name branch; use a content branch only for the plugin's
   anonymous queries.
4. If the response shape comes from a real instance, record it once, then strip
   names, URLs, IDs and paths before it enters the repository.

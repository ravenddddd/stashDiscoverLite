# Releasing

How a version of stashDiscoverLite is made. The plugin ships from this
repository; the plugin index is `ravenddddd/stash-plugin-repo`.

## Versioning

The project follows Semantic Versioning. One version appears in three places
and must agree everywhere:

- `package.json`
- `stashDiscoverLite.yml`
- `PLUGIN_VERSION` in `src/constants.ts`

The artifact tests fail when they drift. A release also gets an annotated git
tag `vX.Y.Z` and a CHANGELOG entry.

The database schema changes at most once per public release, before the
release. `SCHEMA_VERSION` in `backend/store/schema.py` is the baseline; the
module docstring states the version policy, and user data is never dropped.

## Checklist

1. Freeze the scope. Work that arrives after this point goes to the next
   version.
2. Run the checks against a real Stash:
   - `pnpm install`
   - `pnpm test`
   - `pnpm test:e2e` (a running instance and `.env`; see `tests/NOTES.md`)
   - `pnpm build:release`, then install the result with `pnpm dev:install`
3. Bump the version in the three places and move the CHANGELOG's Unreleased
   section to `## [X.Y.Z] - YYYY-MM-DD`.
4. Commit, then tag and push:
   ```
   git tag -a vX.Y.Z -m "stashDiscoverLite X.Y.Z"
   git push origin main --follow-tags
   ```
   Pushing the tag runs `.github/workflows/release.yml`: it checks that the
   tag, the manifest, `package.json` and `PLUGIN_VERSION` agree, runs the
   tests, builds the minified plugin, and creates the GitHub Release with the
   flat zip attached and the CHANGELOG section as its notes.
5. If a release zip has to be produced by hand (no CI, or an offline build),
   run `pnpm build:release` and zip the *contents* of `dist/` (flat, with no
   `dist/` directory inside):
   ```
   cd dist && zip -r ../stashDiscoverLite-X.Y.Z.zip .
   ```
   On PowerShell, `Compress-Archive -Path dist/* -DestinationPath
   stashDiscoverLite-X.Y.Z.zip` puts the same flat contents in the archive.
6. GitHub also adds Source code archives to every release. They are not
   installable: they contain the sources, not the built bundle. Install the
   attached zip, or the index (step 7).
7. Publish the index entry in `ravenddddd/stash-plugin-repo`:
   - add the version to `SOURCES`;
   - run the publish workflow manually; it takes no token, and this repository
     must be public;
   - check that `index.yml` lists the version and the zip's sha256.
   The index does not use this repository's zip: its workflow builds the
   plugin from source and repackages it, with the version
   `<manifest version>-<source commit>`.
8. Test the public path: on a clean Stash (the official Docker image plus a
   Python 3 install), install the plugin from the index and check the version
   it reports.

## Rules

- Never retag or edit a released version. A mistake is a new patch release.
- Do not publish a build whose manifest version differs from the tag; the
  manifest is what Stash reads.
- No secrets in the repository or the release notes. API keys live in the
  instance's configuration.
- `pnpm dev:install` is for local development only; it writes a separate dev
  version and is not a release.

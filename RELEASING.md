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
tag `vX.Y.Z` and a CHANGELOG entry. After a release, bump the three places to
the next planned version before building again, so a development build never
claims a version that has already shipped.

The database schema changes at most once per public release, before the
release. `SCHEMA_VERSION` in `backend/store/schema.py` is the baseline; the
module docstring states the version policy, and user data is never dropped.

## Checklist

1. Freeze the scope. Work that arrives after this point goes to the next
   version.
2. Bump the version in the three places and give the CHANGELOG a
   `## [X.Y.Z] - YYYY-MM-DD` section for the release, moving any unreleased
   entries into it; the date is the day the tag is pushed.
3. Run the checks against a real Stash:
   - `pnpm install`
   - `pnpm test`
   - `pnpm build:release`, then `pnpm dev:install --no-build`, so the instance
     loads the minified build rather than a fresh development rebuild
   - `pnpm test:e2e` (the instance now runs that build; `.env`; see
     `tests/NOTES.md`)
4. Commit, then tag and push:
   ```
   git tag -a vX.Y.Z -m "stashDiscoverLite X.Y.Z"
   git push origin main --follow-tags
   ```
   Pushing the tag runs `.github/workflows/release.yml`: it checks that the
   tag, the manifest, `package.json` and `PLUGIN_VERSION` agree, runs the
   tests, builds the minified plugin, and creates the GitHub Release with the
   flat zip attached and the CHANGELOG section as its notes.
5. Publish the index entry in `ravenddddd/stash-plugin-repo`:
   - the first time, add the plugin's repository to `SOURCES` (one line per
     plugin, never per version); afterwards nothing there changes;
   - run the publish workflow manually; it takes no token, and this repository
     must be public;
   - check that `index.yml` lists the new entry and the zip's sha256.
   The index does not use this repository's zip: its workflow builds the
   plugin from source and repackages it, with the version
   `<manifest version>-<source commit>`. It builds the source repository's
   default branch, not the tag, so publish before committing anything after
   the release commit.
6. Test the public path: on a clean Stash (the official Docker image plus a
   Python 3 install), install the plugin from the index and confirm it reports
   the index entry's version.

## Rules

- Never retag or edit a released version. A mistake is a new patch release.
- No secrets in the repository or the release notes. API keys live in the
  instance's configuration.

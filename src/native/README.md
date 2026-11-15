# Native Stash UI

Files in this directory are **copied from Stash** so the plugin's Discover tab
is 1:1 with Stash's own list pages. They are not written from scratch.

- Upstream: https://github.com/stashapp/stash
- Revision: `9e9ad972643320e737c711884f10e4285f0f3a88` (2026-10-26)
- Upstream path: `ui/v2.5/src/<component path>`
- Licence: GNU Affero General Public License v3 (the repository is AGPL-3.0;
  see `LICENSE` and `NOTICE`)

## Rules for a copied file

1. Keep the structure, class names and behaviour identical; 1:1 is the point.
2. Change only what the plugin runtime forces:
   - imports come from `src/native/stash.ts` (the exposed `PluginApi`
     libraries and small shims) instead of Stash's internal modules;
   - `PatchComponent` becomes the identity shim;
   - `useIntl`/`FormattedMessage` come from the exposed `react-intl`;
   - React, Bootstrap and FontAwesome come from the exposed libraries.
3. Keep a header with the upstream path and revision, and a note for every
   adaptation.
4. No MIT-only assumptions in these files; they are AGPL-3.0.
5. Unused upstream exports are removed: the copy keeps only what the plugin
   renders. Record it in the file's header when it is more than a symbol.

## What is copied and what is not

Copied: presentational components (toolbar, pager, cards, popovers, list table)
and the small hooks they need (focus, wheel guard).

Not copied: Stash's data layer (Apollo queries, `ListFilterModel`, filter
contexts). The plugin feeds the components with catalog data and local state.

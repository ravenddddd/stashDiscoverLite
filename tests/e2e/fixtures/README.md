# End-to-end fixtures

These are synthetic. There is no real performer, scene, image or instance
address in this directory.

- `configuration.ts` — the shape of Stash's `Configuration` response, taken
  from an instance once and reduced: credentials, API keys, machine paths and
  other plugins' settings are removed, and the interface language is fixed to
  `en-GB` so the assertions are written in one language. The `stashBoxes` entry
  is one fake box pointing at `https://stashdb.org/graphql`, which is what the
  synthetic performer's `stash_ids` refer to.
- `performer.ts` / `scenes.ts` / `box.ts` — hand-written data for the plugin's
  own queries and the stash-box responses it consumes.

Requests the router does not recognise fall through to the real Stash; nothing
here writes to it.

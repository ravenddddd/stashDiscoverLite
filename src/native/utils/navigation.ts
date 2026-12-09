/**
 * Copied from Stash, ui/v2.5/src/utils/navigation.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: only `makePerformerScenesUrl` is kept (renamed
 * `performerScenesUrl`); a performer's scenes link is the one the card
 * popovers use. Native builds it through `ListFilterModel`, which is 38 files
 * and depends on Stash's generated GraphQL types, so this module reproduces
 * the same query string for exactly that criterion. The shape matches
 * `criterion.toQueryParams()` + `makeQueryParameters()`:
 *
 *   /scenes?c=<encodeURI(JSON.stringify({type,modifier,value}))>
 *
 * with the reserved characters escaped as native does.
 */

const INCLUDES_ALL = "INCLUDES_ALL";

function encodeCriterion(criterion: Record<string, unknown>): string {
  const json = JSON.stringify(criterion);
  return encodeURI(json).replace(/[?#&;=+]/g, (character) =>
    encodeURIComponent(character)
  );
}

/** `makePerformerScenesUrl` for the performer link on a card. */
export function performerScenesUrl(id: string, name: string): string {
  const criterion = {
    type: "performers",
    modifier: INCLUDES_ALL,
    value: {
      items: [{ id, label: name || `Performer ${id}` }],
      excluded: [],
    },
  };
  return `/scenes?c=${encodeCriterion(criterion)}`;
}

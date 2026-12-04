/**
 * The part of Stash's `utils/navigation.ts` the copied components need.
 *
 * A performer's scenes link is the only one used by the card popovers. Native
 * builds it through `ListFilterModel`; that model is 38 files and depends on
 * Stash's generated GraphQL types, so this module reproduces the same query
 * string for exactly that criterion. The shape matches
 * `criterion.toQueryParams()` + `makeQueryParameters()`:
 *
 *   /scenes?c=<encodeURI(JSON.stringify({type,modifier,value}))>
 *
 * with the reserved characters escaped as native does.
 *
 * Copied logic from Stash revision 9e9ad97; AGPL-3.0.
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

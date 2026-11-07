/**
 * The parts of Stash's `utils/navigation.ts` the copied components need.
 *
 * Only two links are used by the card popovers: a performer's scenes and a
 * tag's scenes. Native builds them through `ListFilterModel`; that model is
 * 38 files and depends on Stash's generated GraphQL types, so this module
 * reproduces the same query string for exactly those two criteria. The shape
 * matches `criterion.toQueryParams()` + `makeQueryParameters()`:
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

/** `makePerformerImagesUrl` for the image count in a card popover. */
export function performerImagesUrl(id: string, name: string): string {
  const criterion = {
    type: "performers",
    modifier: INCLUDES_ALL,
    value: {
      items: [{ id, label: name || `Performer ${id}` }],
      excluded: [],
    },
  };
  return `/images?c=${encodeCriterion(criterion)}`;
}

/** `makeTagScenesUrl` for the tag chips in a card popover. */
export function tagScenesUrl(id: string, name: string): string {
  const criterion = {
    type: "tags",
    modifier: INCLUDES_ALL,
    value: {
      items: [{ id, label: name || `Tag ${id}` }],
      excluded: [],
      depth: 0,
    },
  };
  return `/scenes?c=${encodeCriterion(criterion)}`;
}

/** `makePerformerUrl` for the thumbnail link. */
export function performerUrl(id: string): string {
  return `/performers/${id}`;
}

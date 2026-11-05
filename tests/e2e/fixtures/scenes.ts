/**
 * What the local library holds, as far as the plugin is concerned.
 *
 * `localOwnedScenes` answers the plugin's own "which codes do I already have"
 * query: ABC-001 is owned, so the box list's ABC-001 must be filtered out and
 * only ABC-002 may render.
 */

/** The SPA's FindScenes on a performer page: an empty scenes tab. */
export const emptyScenePage = {
  count: 0,
  filesize: 0,
  duration: 0,
  scenes: [],
};

/** The plugin's ownership query (`findScenes` selecting codes). */
export const localOwnedScenes = {
  count: 1,
  scenes: [{ id: "1", code: "ABC-001", stash_ids: [] }],
};

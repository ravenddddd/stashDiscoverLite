/**
 * The field selection a stash-box scene query asks for.
 *
 * One selection for the list and the modal: the catalog stores what the modal
 * shows, so opening a scene is a local read and there is no second, richer
 * detail query to keep in sync.
 */

export const BOX_SCENE_FIELDS =
  "id title code details release_date production_date director duration " +
  "urls { url site { name icon category { name sort_order } } } " +
  "studio { id name } " +
  "performers { as performer { id name gender birth_date country images { url } } } " +
  "tags { id name } " +
  "images { url }";

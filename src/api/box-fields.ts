/**
 * The field selections a stash-box scene query asks for.
 *
 * Shared by the list query in `api/boxes.ts` and the detail query in the
 * modal, so the two cannot drift apart.
 */

export const BOX_SCENE_FIELDS =
  "id title code details release_date duration " +
  "urls { url site { name } } " +
  "studio { id name } " +
  "performers { as performer { id name images { url } } } " +
  "tags { id name } " +
  "images { url }";

export const BOX_SCENE_DETAIL_FIELDS =
  "id title details release_date production_date code director duration " +
  "urls { url site { name } } " +
  "studio { id name } " +
  "performers { as performer { id name gender images { url } } } " +
  "tags { id name } " +
  "images { url }";

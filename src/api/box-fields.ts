/**
 * The field selections a stash-box scene query asks for.
 *
 * Shared by the GraphQL path in `api/tpdb.ts` and the detail query in the
 * modal, so the list and the modal cannot drift apart.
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

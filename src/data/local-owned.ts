/**
 * How many of an entity's scenes the library already owns on one source.
 *
 * This is the local half of the tab's count: a Stash query, not a catalog
 * read. "Owns on this source" means the scene carries a stash id for that
 * source (`stash_id_endpoint`), which is the same rule the catalog's ownership
 * mirror uses.
 */
import { callGQL } from "@/api/stash";

const QUERY = `query($filter:SceneFilterType!){
  findScenes(scene_filter:$filter, filter:{per_page:0}){count}
}`;

export async function countOwnedOnSource(input: {
  entityType: "performer" | "studio" | "tag";
  localId: string;
  endpoint: string;
}): Promise<number> {
  const entity =
    input.entityType === "studio"
      ? { studios: { value: [input.localId], modifier: "INCLUDES" } }
      : input.entityType === "tag"
        ? { tags: { value: [input.localId], modifier: "INCLUDES" } }
        : { performers: { value: [input.localId], modifier: "INCLUDES" } };
  const data = await callGQL<{ findScenes: { count: number } }>(QUERY, {
    filter: {
      ...entity,
      stash_id_endpoint: { endpoint: input.endpoint, modifier: "NOT_NULL" },
    },
  });
  return Number(data?.findScenes?.count ?? 0);
}

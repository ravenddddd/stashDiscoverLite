/**
 * The entity behind the tab.
 *
 * Both a performer and a studio carry a name and stash_ids, which is all the
 * catalog read needs: the stash id maps the local entity onto each box.
 */
import { callGQL } from "@/api/stash";
import type { StashIdLink } from "@/data/performer-types";

export interface LocalEntity {
  id?: string;
  name?: string;
  stash_ids?: StashIdLink[];
}

const PERFORMER_FIELDS = "id name stash_ids { endpoint stash_id }";

export async function loadLocalPerformer(
  performerId: string
): Promise<LocalEntity | null> {
  const data = await callGQL<{ findPerformer?: LocalEntity | null }>(
    `query($id:ID!){findPerformer(id:$id){${PERFORMER_FIELDS}}}`,
    { id: performerId }
  );
  return data.findPerformer ?? null;
}

/** The studio tab reuses the performer query shape: name + stash_ids. */
export async function loadLocalStudio(
  studioId: string
): Promise<LocalEntity | null> {
  const data = await callGQL<{ findStudio?: LocalEntity | null }>(
    "query($id:ID!){findStudio(id:$id){id name stash_ids{endpoint stash_id}}}",
    { id: studioId }
  );
  return data.findStudio ?? null;
}

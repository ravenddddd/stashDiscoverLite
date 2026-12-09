/**
 * The entity behind the tab.
 *
 * A performer, a studio and a tag all carry a name and stash_ids, which is all
 * the catalog read needs: the stash id maps the local entity onto each box.
 */
import { callGQL } from "@/api/stash";

/** One entry of a local record's `stash_ids`. */
export interface StashIdLink {
  endpoint?: string | null;
  stash_id?: string | number | null;
}

export interface LocalEntity {
  id?: string;
  name?: string;
  stash_ids?: StashIdLink[];
}

const ENTITY_FIELDS = "id name stash_ids { endpoint stash_id }";

export async function loadLocalPerformer(
  performerId: string
): Promise<LocalEntity | null> {
  const data = await callGQL<{ findPerformer?: LocalEntity | null }>(
    `query($id:ID!){findPerformer(id:$id){${ENTITY_FIELDS}}}`,
    { id: performerId }
  );
  return data.findPerformer ?? null;
}

/** The studio tab reuses the performer query shape: name + stash_ids. */
async function loadLocalStudio(studioId: string): Promise<LocalEntity | null> {
  const data = await callGQL<{ findStudio?: LocalEntity | null }>(
    `query($id:ID!){findStudio(id:$id){${ENTITY_FIELDS}}}`,
    { id: studioId }
  );
  return data.findStudio ?? null;
}

/** The tag tab: a tag carries stash ids the same way (v23). */
async function loadLocalTag(tagId: string): Promise<LocalEntity | null> {
  const data = await callGQL<{ findTag?: LocalEntity | null }>(
    `query($id:ID!){findTag(id:$id){${ENTITY_FIELDS}}}`,
    { id: tagId }
  );
  return data.findTag ?? null;
}

/** The loader for one entity kind, so the controller stays a lookup. */
export const LOCAL_LOADERS: Record<
  string,
  (id: string) => Promise<LocalEntity | null>
> = {
  performer: loadLocalPerformer,
  studio: loadLocalStudio,
  tag: loadLocalTag,
};

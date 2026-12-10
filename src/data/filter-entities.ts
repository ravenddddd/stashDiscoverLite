/**
 * The performers, studios and tags a filter picker offers.
 *
 * The filter dialog is a port of Stash's, and Stash's own picker queries the
 * local library. This one asks the plugin's store instead: a scene row's link
 * is a *box* id, so the ids the criterion compares have to be box ids too — a
 * local performer id would match nothing and the filter would silently return
 * an empty list.
 *
 * One request per (source, kind, term). The term is what the reader typed;
 * the answer is ordered by how many stored scenes carry the entity, which is
 * what makes an unfiltered list useful.
 */
import { catalogEntities } from "@/api/catalog";

/**
 * The entity set a picker asks for, in the op's own plural spelling — not
 * `EntityKind`'s singular performer/studio/tag.
 */
export type FilterEntityKind = "performers" | "studios" | "tags";

interface FilterEntity {
  id: string;
  /** The source's own name. */
  name: string;
  /** The library record's name, when the entity is linked there. */
  local_name?: string;
  count: number;
  /** Absent when Stash could not answer; false means cloud-only. */
  in_library?: boolean;
}

export async function loadFilterEntities(input: {
  endpoint: string;
  kind: FilterEntityKind;
  q?: string;
  limit?: number;
  /**
   * The list's own filters, so the picker offers the entities of the rows on
   * screen rather than the whole catalog (the server applies them to the
   * scenes it counts).
   */
  scope?: Record<string, unknown>;
}): Promise<FilterEntity[]> {
  const result = await catalogEntities<FilterEntity[]>({
    endpoint: input.endpoint,
    kind: input.kind,
    q: input.q ?? "",
    limit: input.limit ?? 200,
    scope: input.scope,
  });
  return Array.isArray(result) ? result : [];
}

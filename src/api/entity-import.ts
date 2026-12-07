/**
 * Importing a source-only entity into the library, through the backend.
 *
 * The quick import does not build a create input itself: the backend's
 * importer owns that translation and the parent studio, so both this button
 * and a download's import create the same record. What comes back is enough
 * for the button to word the outcome: whether the entity was already there,
 * whether a name match was linked to the source, and what was refused.
 */
import type { EntityKind } from "@/data/entity-kind";
import { runPluginOp } from "./plugin-op";

export interface ImportWarning {
  kind: string;
  name: string;
  reason: string;
  other?: string;
}

export interface EntityImportResult {
  /** The local record's id, or null when nothing was created or matched. */
  id: string | null;
  /** True when this call created the record. */
  created: boolean;
  /** True when a name/alias match was given the source link. */
  linked: boolean;
  warnings: ImportWarning[];
}

/** One source entity as a local record: found, linked or created. */
export async function importEntity(
  kind: EntityKind,
  endpoint: string,
  stashId: string,
  name?: string
): Promise<EntityImportResult> {
  return runPluginOp<EntityImportResult>({
    mode: "store",
    op: "entity.import",
    payload: { kind, endpoint, stash_id: stashId, name },
  });
}

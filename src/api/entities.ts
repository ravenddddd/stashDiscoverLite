/**
 * The entity states the mirror holds, for the settings list.
 *
 * The op refreshes the mirror from Stash's database before answering, so the
 * list is current even after a state was edited in Stash's own UI.
 */
import { runPluginOp } from "./plugin-op";

export type EntityStateKind = "performer" | "studio" | "tag";

export interface EntityStateRow {
  endpoint: string;
  kind: EntityStateKind;
  /** The entity's id on that source. */
  box_id: string;
  state: "subscribed" | "ignored";
  name: string;
  /** The local record's id — what a custom field is written on. */
  local_id: string;
}

export async function entityStates(): Promise<EntityStateRow[]> {
  const result = await runPluginOp<{ entities: EntityStateRow[] }>({
    mode: "store",
    op: "entities.list",
    payload: {},
  });
  return result?.entities ?? [];
}

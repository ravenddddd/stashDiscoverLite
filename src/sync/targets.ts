/**
 * What the catalog should crawl.
 *
 * Targets are derived from the library, never stored as the source of truth:
 * every performer and studio that carries a stash-box id on a configured
 * source, every followed performer, and one `recent` target per source. The
 * server keeps the cursor for each; this function only decides the list.
 */
import type { StashBox } from "../config/boxes";

export interface StashIdRow {
  endpoint?: string | null;
  stash_id?: string | null;
}

export interface LocalEntity {
  id?: string;
  stash_ids?: StashIdRow[] | null;
}

export interface FollowedRef {
  endpoint?: string;
  stashId?: string;
}

export type SyncTargetKind = "performer" | "studio" | "recent";

export interface SyncTargetInput {
  endpoint: string;
  kind: SyncTargetKind;
  targetId: string;
}

export function buildSyncTargets(input: {
  boxes: readonly StashBox[];
  performers: readonly LocalEntity[];
  studios: readonly LocalEntity[];
  followed?: readonly FollowedRef[];
}): SyncTargetInput[] {
  const endpoints = new Set(
    input.boxes.map((box) => String(box.endpoint ?? "").toLowerCase())
  );
  const out: SyncTargetInput[] = [];
  const seen = new Set<string>();

  const add = (endpoint: string, kind: SyncTargetKind, targetId: string) => {
    const ep = String(endpoint ?? "").toLowerCase();
    if (!endpoint || !endpoints.has(ep)) return;
    const id = String(targetId ?? "")
      .trim()
      .toLowerCase();
    const key = `${ep}|${kind}|${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ endpoint: ep, kind, targetId: id });
  };

  for (const performer of input.performers) {
    for (const link of performer.stash_ids ?? []) {
      if (link?.endpoint && link.stash_id) {
        add(link.endpoint, "performer", String(link.stash_id));
      }
    }
  }
  for (const studio of input.studios) {
    for (const link of studio.stash_ids ?? []) {
      if (link?.endpoint && link.stash_id) {
        add(link.endpoint, "studio", String(link.stash_id));
      }
    }
  }
  for (const followed of input.followed ?? []) {
    if (followed?.endpoint && followed.stashId) {
      add(followed.endpoint, "performer", followed.stashId);
    }
  }
  // `recent` has no entity id; its key is the endpoint alone.
  for (const endpoint of endpoints) {
    add(endpoint, "recent", "");
  }

  return out;
}

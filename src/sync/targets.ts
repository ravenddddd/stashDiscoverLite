/**
 * What the catalog should crawl.
 *
 * Three things: every subscribed entity, and one `recent` and one `trending`
 * target per source (the exploration views need the source's own streams).
 * Nothing else is crawled without being asked — the library holding an entity
 * is what makes it browsable, not what makes it fetched, so a large library
 * no longer queues every filmography it knows about.
 *
 * The subscription carries the box link it was made with. The server keeps the
 * cursor for each target; this function only decides the list.
 */
import type { StashBox } from "@/config/boxes";

export interface SubscriptionRef {
  /** "performer" or "studio"; the pair with the id is the subscription. */
  entityType?: string | null;
  endpoint?: string | null;
  stashId?: string | null;
}

export type SyncTargetKind = "performer" | "studio" | "recent" | "trending";

export interface SyncTargetInput {
  endpoint: string;
  kind: SyncTargetKind;
  targetId: string;
}

export function buildSyncTargets(input: {
  boxes: readonly StashBox[];
  subscriptions: readonly SubscriptionRef[];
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

  for (const subscription of input.subscriptions) {
    const kind = targetKind(subscription.entityType);
    if (!kind) continue;
    if (!subscription.endpoint || !subscription.stashId) continue;
    add(subscription.endpoint, kind, subscription.stashId);
  }
  // `recent` and `trending` have no entity id; their key is the endpoint.
  for (const endpoint of endpoints) {
    add(endpoint, "recent", "");
    add(endpoint, "trending", "");
  }

  return out;
}

/** The target kind a subscription names, or null when it names neither. */
function targetKind(
  entityType: string | null | undefined
): SyncTargetKind | null {
  const value = String(entityType ?? "")
    .trim()
    .toLowerCase();
  if (value === "performer" || value === "studio") return value;
  return null;
}

/**
 * The server-side decisions: ignored and wanted.
 *
 * There is one decision per (kind, `<endpoint>:<box scene id>`), with no URL
 * expansion and no per-performer ignore. The module keeps a loaded copy so the
 * UI can answer "is this ignored?" synchronously, and every write updates that
 * copy before the op answers (the click must not wait for a round trip).
 */
import {
  type DecisionKind,
  decisionClear,
  decisionSet,
  decisionsList,
} from "@/api/decisions";

/** `<endpoint>:<id>`, lower-cased — the key the store uses. */
function decisionKey(endpoint: string, sceneId: string): string {
  return `${String(endpoint || "").toLowerCase()}:${String(sceneId || "").toLowerCase()}`;
}

let kinds = new Map<string, DecisionKind>();
/** When each decision was made — the lists' "marked" order. */
let marks = new Map<string, number>();
let loading: Promise<void> | null = null;

/** Load (or reload) the decisions. Safe to call more than once. */
export function reloadDecisions(): Promise<void> {
  if (loading) return loading;
  loading = decisionsList()
    .then((rows) => {
      const next = new Map<string, DecisionKind>();
      const times = new Map<string, number>();
      for (const row of rows) {
        if (!row?.key) continue;
        const key = String(row.key).toLowerCase();
        next.set(key, row.kind);
        times.set(key, Number(row.created_at) || 0);
      }
      kinds = next;
      marks = times;
    })
    .catch(() => {
      // The store is unavailable (no Python): every answer is "none" and the
      // plugin still renders, which is what it did before the store existed.
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function decisionKindOf(
  endpoint: string,
  sceneId: string
): DecisionKind | null {
  return kinds.get(decisionKey(endpoint, sceneId)) ?? null;
}

/** The decision's timestamp, or 0 when the scene carries none. */
export function markedAt(endpoint: string, sceneId: string): number {
  return marks.get(decisionKey(endpoint, sceneId)) ?? 0;
}

export function isIgnored(endpoint: string, sceneId: string): boolean {
  return decisionKindOf(endpoint, sceneId) === "ignored";
}

/**
 * Write one decision. The local copy is updated first so the card can hide
 * immediately; a failed write rolls it back and reports `ok: false`.
 */
export async function setDecision(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ ok: boolean; key: string; error?: unknown }> {
  const key = decisionKey(endpoint, sceneId);
  const previous = kinds.get(key);
  kinds.set(key, kind);
  marks.set(key, Date.now());
  try {
    await decisionSet(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch (error) {
    if (previous) kinds.set(key, previous);
    else kinds.delete(key);
    marks.delete(key);
    return { ok: false, key, error };
  }
}

/** Remove one decision (the undo path). */
export async function clearDecision(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ ok: boolean; key: string; error?: unknown }> {
  const key = decisionKey(endpoint, sceneId);
  const previous = kinds.get(key);
  const previousMark = marks.get(key);
  if (previous === kind) kinds.delete(key);
  marks.delete(key);
  try {
    await decisionClear(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch (error) {
    if (previous) {
      kinds.set(key, previous);
      if (previousMark !== undefined) marks.set(key, previousMark);
    }
    return { ok: false, key, error };
  }
}

/**
 * The server-side decisions: ignored and wanted.
 *
 * v20 has one decision per (kind, `<endpoint>:<box scene id>`), with no URL
 * expansion and no per-performer ignore. The module keeps a loaded copy so the
 * UI can answer "is this ignored?" synchronously, and every write updates that
 * copy before the op answers (the click must not wait for a round trip).
 */
import {
  type DecisionKind,
  decisionClear,
  decisionSet,
  decisionsList,
} from "@/api/catalog";

/** `<endpoint>:<id>`, lower-cased — the key the store uses. */
export function decisionKey(endpoint: string, sceneId: string): string {
  return `${String(endpoint || "").toLowerCase()}:${String(sceneId || "").toLowerCase()}`;
}

/** Split a key back into its two parts. */
export function decisionParts(key: string): { endpoint: string; id: string } {
  const text = String(key || "");
  const cut = text.lastIndexOf(":");
  if (cut <= 0) return { endpoint: text, id: "" };
  return { endpoint: text.slice(0, cut), id: text.slice(cut + 1) };
}

let kinds = new Map<string, DecisionKind>();
/** When each decision was made — the lists' "marked" order. */
let marks = new Map<string, number>();
let loading: Promise<void> | null = null;

/** Load (or reload) the decisions. Safe to call more than once. */
export function reload(): Promise<void> {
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

export function kindOf(endpoint: string, sceneId: string): DecisionKind | null {
  return kinds.get(decisionKey(endpoint, sceneId)) ?? null;
}

/** The decision's timestamp, or 0 when the scene carries none. */
export function markedAt(endpoint: string, sceneId: string): number {
  return marks.get(decisionKey(endpoint, sceneId)) ?? 0;
}

export function isIgnored(endpoint: string, sceneId: string): boolean {
  return kindOf(endpoint, sceneId) === "ignored";
}

/**
 * Write one decision. The local copy is updated first so the card can hide
 * immediately; a failed write rolls it back and reports `ok: false`.
 */
export async function set(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ ok: boolean; key: string; error?: string }> {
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
    return {
      ok: false,
      key,
      error: String((error as Error)?.message ?? error),
    };
  }
}

/** Remove one decision (the undo path). */
export async function clear(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ ok: boolean; key: string }> {
  const key = decisionKey(endpoint, sceneId);
  const previous = kinds.get(key);
  const previousMark = marks.get(key);
  if (previous === kind) kinds.delete(key);
  marks.delete(key);
  try {
    await decisionClear(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch {
    if (previous) {
      kinds.set(key, previous);
      if (previousMark !== undefined) marks.set(key, previousMark);
    }
    return { ok: false, key };
  }
}

/** Remove by key (the undo toast and the ignored manager hold keys). */
export async function clearKey(
  kind: DecisionKind,
  key: string
): Promise<{ ok: boolean }> {
  const parts = decisionParts(key);
  const result = await clear(kind, parts.endpoint, parts.id);
  return { ok: result.ok };
}

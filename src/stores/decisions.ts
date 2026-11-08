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
let loadedAt = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // One broken subscriber must not stop the others.
    }
  }
}

/** Subscribe to changes; returns the unsubscribe function. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Load (or reload) the decisions. Safe to call more than once. */
export function reload(): Promise<void> {
  if (loading) return loading;
  loading = decisionsList()
    .then((rows) => {
      const next = new Map<string, DecisionKind>();
      for (const row of rows) {
        if (row?.key) next.set(String(row.key).toLowerCase(), row.kind);
      }
      kinds = next;
      loadedAt = Date.now();
      notify();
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

/** Resolve once the first load has finished (or failed). */
export function whenReady(): Promise<void> {
  if (loadedAt) return Promise.resolve();
  return reload();
}

export function kindOf(endpoint: string, sceneId: string): DecisionKind | null {
  return kinds.get(decisionKey(endpoint, sceneId)) ?? null;
}

export function isIgnored(endpoint: string, sceneId: string): boolean {
  return kindOf(endpoint, sceneId) === "ignored";
}

export function isWanted(endpoint: string, sceneId: string): boolean {
  return kindOf(endpoint, sceneId) === "wanted";
}

/** A snapshot of the keys carrying one decision. */
export function keysOf(kind: DecisionKind): string[] {
  const out: string[] = [];
  for (const [key, value] of kinds) {
    if (value === kind) out.push(key);
  }
  return out;
}

export function counts(): { ignored: number; wanted: number } {
  let ignored = 0;
  let wanted = 0;
  for (const value of kinds.values()) {
    if (value === "ignored") ignored++;
    else if (value === "wanted") wanted++;
  }
  return { ignored, wanted };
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
  notify();
  try {
    await decisionSet(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch (error) {
    if (previous) kinds.set(key, previous);
    else kinds.delete(key);
    notify();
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
  if (previous === kind) kinds.delete(key);
  notify();
  try {
    await decisionClear(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch {
    if (previous) kinds.set(key, previous);
    notify();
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

/** Toggle the "wanted" flag on one scene. */
export async function toggleWanted(
  endpoint: string,
  sceneId: string
): Promise<DecisionKind | null> {
  if (isWanted(endpoint, sceneId)) {
    await clear("wanted", endpoint, sceneId);
    return null;
  }
  await set("wanted", endpoint, sceneId);
  return "wanted";
}

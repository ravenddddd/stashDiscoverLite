/**
 * The server-side decisions: hidden and wanted.
 *
 * There is one decision per (kind, `<endpoint>:<box scene id>`), with no URL
 * expansion and no per-performer hide. The store keeps a loaded copy so the
 * UI can answer "is this hidden?" synchronously, and every write updates that
 * copy before the op answers (the click must not wait for a round trip).
 */
import { create } from "zustand";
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

/** One decision, as the server stores it: the kind and when it was made. */
interface DecisionRecord {
  kind: DecisionKind;
  /** The lists' "marked" order; 0 when the store answered none. */
  at: number;
}

export const useDecisions = create<{
  decisions: ReadonlyMap<string, DecisionRecord>;
  /** Whether the server's decision list has been read once. */
  loaded: boolean;
}>(() => ({
  decisions: new Map(),
  loaded: false,
}));

let loading: Promise<void> | null = null;
/** Local writes by key: the latest revision, and the ones still in flight. */
let writeRevision = 0;
const keyRevisions = new Map<string, number>();
const pendingWrites = new Map<string, number>();

function beginWrite(key: string): number {
  const revision = ++writeRevision;
  keyRevisions.set(key, revision);
  pendingWrites.set(key, revision);
  return revision;
}

function finishWrite(key: string, revision: number): void {
  if (pendingWrites.get(key) === revision) pendingWrites.delete(key);
}

/** Replace one decision, leaving every other key untouched. */
function updateDecision(key: string, record: DecisionRecord | null): void {
  const current = useDecisions.getState().decisions;
  const existing = current.get(key) ?? null;
  if (existing === record) return;
  const next = new Map(current);
  if (record) next.set(key, record);
  else next.delete(key);
  useDecisions.setState({ decisions: next });
}

/** Load (or reload) the decisions. Safe to call more than once. */
export function reloadDecisions(): Promise<void> {
  if (loading) return loading;
  const requestedAt = writeRevision;
  const pendingAtStart = new Set(pendingWrites.keys());
  loading = decisionsList()
    .then((rows) => {
      const next = new Map<string, DecisionRecord>();
      for (const row of rows) {
        if (!row?.key) continue;
        const key = String(row.key).toLowerCase();
        next.set(key, {
          kind: row.kind,
          at: Number(row.created_at) || 0,
        });
      }
      // Local writes made while the list was in flight, or still on the wire
      // from before it started, win over the list's snapshot.
      const current = useDecisions.getState().decisions;
      for (const [key, revision] of keyRevisions) {
        if (
          revision <= requestedAt &&
          !pendingAtStart.has(key) &&
          !pendingWrites.has(key)
        ) {
          continue;
        }
        const record = current.get(key);
        if (record) next.set(key, record);
        else next.delete(key);
      }
      for (const [key, revision] of keyRevisions) {
        if (revision <= requestedAt && !pendingWrites.has(key)) {
          keyRevisions.delete(key);
        }
      }
      useDecisions.setState({ decisions: next, loaded: true });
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
  return (
    useDecisions.getState().decisions.get(decisionKey(endpoint, sceneId))
      ?.kind ?? null
  );
}

/** The decision's timestamp, or 0 when the scene carries none. */
export function markedAt(endpoint: string, sceneId: string): number {
  return (
    useDecisions.getState().decisions.get(decisionKey(endpoint, sceneId))?.at ??
    0
  );
}

/** Whether the decisions list has been read from the server at least once. */
export function decisionsLoaded(): boolean {
  return useDecisions.getState().loaded;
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
  const token = beginWrite(key);
  const previous = useDecisions.getState().decisions.get(key);
  updateDecision(key, { kind, at: Date.now() });
  try {
    await decisionSet(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch (error) {
    // Only roll back if no newer click has taken this key since.
    if (keyRevisions.get(key) === token) {
      updateDecision(key, previous ?? null);
    }
    return { ok: false, key, error };
  } finally {
    finishWrite(key, token);
  }
}

/** Remove one decision (the undo path). */
export async function clearDecision(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ ok: boolean; key: string; error?: unknown }> {
  const key = decisionKey(endpoint, sceneId);
  const previous = useDecisions.getState().decisions.get(key);
  // Only this kind's decision is removed; another kind's row is untouched.
  const changes = previous?.kind === kind;
  const token = changes ? beginWrite(key) : null;
  if (token !== null) updateDecision(key, null);
  try {
    await decisionClear(kind, endpoint, sceneId);
    return { ok: true, key };
  } catch (error) {
    if (token !== null && keyRevisions.get(key) === token) {
      updateDecision(key, previous ?? null);
    }
    return { ok: false, key, error };
  } finally {
    if (token !== null) finishWrite(key, token);
  }
}

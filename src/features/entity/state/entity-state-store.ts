/**
 * What this session knows about each entity's subscribed/ignored state, and
 * the one path a write takes.
 *
 * The truth is Stash's custom field (`entity-state-api`); this store is the
 * answer as the page last saw it, so a button, a card mark and the injected
 * tab all read the same value instead of each asking Stash again. Every
 * surface subscribes and re-renders when one of them writes: the native
 * entity page's buttons (features/entity/state/subscribe), the Discover entity
 * pages and the injected tab.
 *
 * **Nothing polls.** The store is filled at install by one query for the
 * entity the page names and one list query for every entity that has a state
 * (the card marks). A click lands immediately and the write either confirms
 * it or is answered by the server's truth. Nothing is persisted: a page load
 * asks again, so a value changed elsewhere is never shadowed by an old copy.
 */
import {
  type EntityKind,
  type EntityState,
  entityStateKey,
  fetchState,
  fetchStates,
  writeState,
} from "./entity-state-api";

/** `performer:12` -> the state this session knows for that entity. */
const states = new Map<string, EntityState>();

/**
 * Writes still on the wire, per entity.
 *
 * Two clicks in a row must reach Stash in the order they were made, and a
 * failure has to be answered with the server's truth *after* the earlier
 * write has settled — otherwise a slow failed write undoes the click that
 * followed it.
 */
const writes = new Map<string, Promise<void>>();

/**
 * A version per entity, bumped by every click.
 *
 * A read that started before a click describes the state Stash had then; it
 * must not paint over the click when it lands. The reader records the
 * version it saw and applies its answer only if no click has happened since.
 */
const revisions = new Map<string, number>();

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Re-render on every change; returns the unsubscribe a React store wants. */
export function subscribeEntityStates(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The state this session knows, or null. */
export function entityStateOf(
  kind: EntityKind,
  id: string
): EntityState | null {
  return states.get(entityStateKey(kind, id)) ?? null;
}

/** Every entity this session knows a state for — what the card marks draw. */
export function knownEntityStates(): ReadonlyMap<string, EntityState> {
  return states;
}

/** Writes one entity's answer into the store and repaints. */
function apply(key: string, state: EntityState | null): void {
  if (state) states.set(key, state);
  else states.delete(key);
  notify();
}

/**
 * Set an entity's state, or clear it.
 *
 * The click lands now; the write either confirms it or is answered by
 * `refreshOne`, which asks Stash what actually happened.
 */
export function setEntityState(
  kind: EntityKind,
  id: string,
  next: EntityState | null
): Promise<void> {
  const key = entityStateKey(kind, id);
  const revision = (revisions.get(key) ?? 0) + 1;
  revisions.set(key, revision);
  apply(key, next);

  const previous = writes.get(key) ?? Promise.resolve();
  const run = previous
    .then(() => writeState(kind, id, next))
    // The server's truth answers *this* write: a newer click owns the key
    // and its own reconciliation, so only apply when none has happened.
    .catch(() => refreshOne(kind, id, revision));
  writes.set(key, run);
  void run.then(() => {
    if (writes.get(key) === run) writes.delete(key);
  });
  // The caller can wait for Stash to have the value: a surface that reloads
  // after the click (the injected tab restoring an ignored entity) must read
  // after the write, not while the old value is still in the field.
  return run;
}

/**
 * Ask Stash what one entity's state is, and put the answer in the store.
 *
 * A failed read is not an answer: the store is left as it was rather than
 * flipping a button the server never disagreed with.
 */
export async function refreshOne(
  kind: EntityKind,
  id: string,
  expectedRevision?: number
): Promise<void> {
  const key = entityStateKey(kind, id);
  // A click owns the key until its write settles; only the write's own
  // reconciliation may read through it (it passes its revision).
  if (expectedRevision === undefined && writes.has(key)) return;
  const started = expectedRevision ?? revisions.get(key) ?? 0;
  let state: EntityState | null;
  try {
    state = await fetchState(kind, id);
  } catch {
    return;
  }
  if ((revisions.get(key) ?? 0) !== started) return;
  apply(key, state);
}

/**
 * Every entity with a state, which is what the card marks are drawn from.
 *
 * Merged rather than replaced: an entity whose write is still on the wire was
 * answered by a query that started before the click, and letting its answer
 * win would put the click back on screen as though it had failed.
 */
export async function refreshEntityStates(): Promise<void> {
  let found: Map<string, EntityState>;
  try {
    found = await fetchStates();
  } catch {
    return;
  }
  const started = new Map(revisions);
  const untouched = (key: string): boolean =>
    !writes.has(key) && (revisions.get(key) ?? 0) === (started.get(key) ?? 0);
  for (const key of Array.from(states.keys())) {
    if (!found.has(key) && untouched(key)) states.delete(key);
  }
  for (const [key, state] of found) {
    // The answer was in flight while a click landed, or a write is still on
    // the wire: the click wins.
    if (!untouched(key)) continue;
    states.set(key, state);
  }
  notify();
}

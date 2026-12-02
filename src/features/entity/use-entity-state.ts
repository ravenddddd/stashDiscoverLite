/**
 * The state of one entity, as a component reads and writes it.
 *
 * The value comes from the session store (`entity-state-store`), so every
 * surface in the same bundle shows the same answer the moment one of them
 * writes. The store may be older than Stash's field — an edit made in another
 * tab, or before this session started — so the hook asks once per entity.
 */
import { React } from "@/ui/react";
import type { EntityKind, EntityState } from "./entity-state-api";
import {
  entityStateOf,
  knownEntityStates,
  refreshOne,
  setEntityState,
  subscribeEntityStates,
} from "./entity-state-store";

export interface EntityStateView {
  state: EntityState | null;
  /** Resolves once Stash has the value (or answered with its own). */
  set(next: EntityState | null): Promise<void> | void;
  /** The server answered (or refused); before that the state reads empty. */
  ready: boolean;
}

/**
 * Every state this session knows, as one map.
 *
 * A surface listing several entities at once (the scene dialog's performers,
 * studio and tags) must not run `useEntityState` per row: each of those asks
 * the server once. The install already asked for every entity with a state
 * (`refreshEntityStates`), so the store is the answer, and this only
 * re-renders when one of those answers changes.
 */
export function useKnownEntityStates(): ReadonlyMap<string, EntityState> {
  const [snapshot, setSnapshot] = React.useState<
    ReadonlyMap<string, EntityState>
  >(() => new Map(knownEntityStates()));
  React.useEffect(
    () =>
      subscribeEntityStates(() => setSnapshot(new Map(knownEntityStates()))),
    []
  );
  return snapshot;
}

export function useEntityState(
  kind: EntityKind,
  id: string | null | undefined
): EntityStateView {
  const wanted = id ?? "";
  const state = React.useSyncExternalStore(subscribeEntityStates, () =>
    wanted ? entityStateOf(kind, wanted) : null
  );
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    if (!wanted) {
      setReady(true);
      return;
    }
    let live = true;
    setReady(false);
    void refreshOne(kind, wanted).finally(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, [kind, wanted]);

  return {
    state,
    set: (next) => (wanted ? setEntityState(kind, wanted, next) : undefined),
    ready,
  };
}

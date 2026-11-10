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
  refreshOne,
  setEntityState,
  subscribeEntityStates,
} from "./entity-state-store";

export interface EntityStateView {
  state: EntityState | null;
  set(next: EntityState | null): void;
  /** The server answered (or refused); before that the state reads empty. */
  ready: boolean;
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
    set: (next) => {
      if (wanted) setEntityState(kind, wanted, next);
    },
    ready,
  };
}

/**
 * The state of the entity a Discover page is showing.
 *
 * The state lives in Stash's custom field, keyed by the **local** record — a
 * box-only entity has none, and then the hook answers "no state" and writes
 * nothing. A click is optimistic: the buttons follow it at once and revert if
 * Stash refuses the write.
 */
import {
  type EntityKind,
  type EntityState,
  fetchState,
  writeState,
} from "@/features/entity/entity-state-api";
import { React } from "@/ui/react";

export interface EntityStateView {
  state: EntityState | null;
  set(next: EntityState | null): void;
  /** The server answered (or refused); before that the buttons assume empty. */
  ready: boolean;
}

export function useEntityState(
  kind: EntityKind,
  localId: string | null | undefined
): EntityStateView {
  const [state, setState] = React.useState<EntityState | null>(null);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    if (!localId) {
      setState(null);
      setReady(true);
      return;
    }
    let live = true;
    setReady(false);
    fetchState(kind, localId)
      .then((value) => {
        if (!live) return;
        setState(value);
        setReady(true);
      })
      .catch(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, [kind, localId]);

  const set = (next: EntityState | null): void => {
    if (!localId) return;
    const previous = state;
    setState(next);
    void writeState(kind, localId, next).catch(() => setState(previous));
  };

  return { state, set, ready };
}

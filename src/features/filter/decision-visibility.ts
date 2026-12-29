/**
 * How a scene's current decision state filters a list.
 *
 * The catalog answers each row's state at read time. A decision made after
 * that read lives in the decisions store first, so a list can project the
 * newer state onto rows already on screen until the next read lands.
 */
import { isSceneState, type SceneStateFilter } from "@/config/scene-state";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import {
  decisionKindOf,
  decisionsLoaded,
  useDecisions,
} from "@/stores/decisions";
import { useDecisionRepaint } from "@/stores/decision-repaint";
import { React } from "@/ui/react";
import { multiValuesOf } from "./criteria";

/** The row fields the decision key and state are read from. */
export interface DecisionItem {
  endpoint?: unknown;
  box?: { endpoint?: unknown } | null;
  scene?: { id?: unknown } | null;
  state?: string;
}

function sceneStateValues(model: ListFilterModel): SceneStateFilter[] {
  return multiValuesOf(model, "scene_state").filter(isSceneState);
}

/** A stable key for the scene_state criterion's readable values. */
export function sceneStateKeyOf(model: ListFilterModel): string {
  return sceneStateValues(model).sort().join(",");
}

/**
 * The decision states the list asks for, or null for every state.
 *
 * The decision filter is the criterion's whole set, not the toolbar's
 * one-word display of it. Absent or unknown values mean every state, which is
 * what the server answers too.
 */
export function sceneStateSetOf(
  model: ListFilterModel
): ReadonlySet<string> | null {
  const named = sceneStateValues(model);
  return named.length ? new Set(named) : null;
}

/**
 * A row's current decision state, with the store taking over once it has
 * loaded. Before the first decisions read, the row's own catalog answer is
 * the only state available.
 */
export function decisionStateOfItem(item: DecisionItem): SceneStateFilter {
  if (!decisionsLoaded()) {
    const state = item.state ?? "";
    return isSceneState(state) ? state : "normal";
  }
  const endpoint = String(item.endpoint ?? item.box?.endpoint ?? "");
  const sceneId = String(item.scene?.id ?? "");
  return decisionKindOf(endpoint, sceneId) ?? "normal";
}

/** The rows the scene_state criterion leaves visible. */
export function filterItemsBySceneState<T extends DecisionItem>(
  items: readonly T[],
  states: ReadonlySet<string> | null
): T[] {
  if (!states) return items as T[];
  return items.filter((item) => states.has(decisionStateOfItem(item)));
}

/**
 * Project the decisions store onto the rows already on screen, recomputing
 * only when the rows, the criterion, or a flushed repaint changes.
 */
export function useSceneStateFilteredItems<T extends DecisionItem>(
  items: readonly T[] | undefined,
  model: ListFilterModel,
  repaintRevision?: number
): T[] {
  const revision = useDecisionRepaint((state) => state.revision);
  const loaded = useDecisions((state) => state.loaded);
  const stateKey = sceneStateKeyOf(model);
  const effectiveRevision = repaintRevision ?? revision;
  return React.useMemo(() => {
    const states = stateKey ? new Set(stateKey.split(",")) : null;
    return filterItemsBySceneState(items ?? [], states);
  }, [items, stateKey, effectiveRevision, loaded]);
}

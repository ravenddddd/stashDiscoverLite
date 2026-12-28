/**
 * The tri-state scene filter: normal, wanted or hidden.
 *
 * The state is a criterion on the list, like the release window; `normal`
 * means a scene that is neither wanted nor hidden. The library half is a
 * separate `library` criterion (missing, owned, or both), so it is not part
 * of this state. The saved answer lives in `config/list-preferences`.
 */
export const SCENE_STATE_VALUES = ["normal", "wanted", "hidden"] as const;

export type SceneStateFilter = (typeof SCENE_STATE_VALUES)[number];

/** The next state in the cycle: normal → wanted → hidden → normal. */
export function nextSceneState(current: SceneStateFilter): SceneStateFilter {
  if (current === "normal") return "wanted";
  if (current === "wanted") return "hidden";
  return "normal";
}

/** Whether a decoded value is one of the three scene states. */
export function isSceneState(value: string): value is SceneStateFilter {
  return (SCENE_STATE_VALUES as readonly string[]).includes(value);
}

// The spelling before 1.1.0, kept only to read old saved data and addresses.
const LEGACY_HIDDEN_STATE = "ignored";

/** One value with the old `ignored` spelling mapped to `hidden`. */
export function normalizeSceneState(value: string): string {
  return value === LEGACY_HIDDEN_STATE ? "hidden" : value;
}

/** A list with every old spelling mapped; no copy when nothing changes. */
export function normalizeSceneStates(values: string[]): string[] {
  return values.some((value) => value === LEGACY_HIDDEN_STATE)
    ? values.map(normalizeSceneState)
    : values;
}

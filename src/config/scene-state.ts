/**
 * The tri-state scene filter: normal, wanted or ignored.
 *
 * The state is a criterion on the list, like the release window; `normal`
 * means a scene that is neither wanted nor ignored. The library half is a
 * separate `library` criterion (missing, owned, or both), so it is not part
 * of this state. The saved answer lives in `config/list-preferences`.
 */
export type SceneStateFilter = "normal" | "wanted" | "ignored";

/** The next state in the cycle: normal → wanted → ignored → normal. */
export function nextSceneState(current: SceneStateFilter): SceneStateFilter {
  if (current === "normal") return "wanted";
  if (current === "wanted") return "ignored";
  return "normal";
}

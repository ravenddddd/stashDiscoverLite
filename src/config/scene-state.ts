/**
 * The tri-state scene filter: normal, wanted or ignored.
 *
 * One page-layer value, like Stash's own list filters: it rides in the
 * address (`state=wanted|ignored`) and is forgotten with the page. `normal`
 * is the absence of the parameter — a scene that is neither wanted nor
 * ignored. Owned scenes are a separate axis: every read still asks for
 * `missing_only`, so the plugin never shows the library's own rows.
 */
export type SceneStateFilter = "normal" | "wanted" | "ignored";

const PARAM = "state";

/**
 * The `state` parameter's value, or null when the address names none.
 *
 * Null is not `normal`: a caller that already holds a value (a deep link's
 * captured intent, say) must be able to tell "the address says nothing" from
 * "the address says normal" — the first leaves the value alone.
 */
export function sceneStateFromSearch(search: string): SceneStateFilter | null {
  try {
    const value = new URLSearchParams(search || "").get(PARAM);
    if (value === "wanted" || value === "ignored") return value;
    if (value === "normal") return "normal";
  } catch {
    // A malformed address names nothing.
  }
  return null;
}

/** The value a page uses: the address's, or normal when it names none. */
export function resolveSceneState(search: string): SceneStateFilter {
  return sceneStateFromSearch(search) ?? "normal";
}

/** The next state in the cycle: normal → wanted → ignored → normal. */
export function nextSceneState(current: SceneStateFilter): SceneStateFilter {
  if (current === "normal") return "wanted";
  if (current === "wanted") return "ignored";
  return "normal";
}

/**
 * `url` with the `state` parameter set, or removed when the value is normal.
 * The rest of the query (the tab, the page, the released filter) is kept.
 */
export function withSceneStateParam(
  url: string,
  state: SceneStateFilter
): string {
  const hashAt = url.indexOf("#");
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const body = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = body.indexOf("?");
  const path = queryAt >= 0 ? body.slice(0, queryAt) : body;
  const params = new URLSearchParams(
    queryAt >= 0 ? body.slice(queryAt + 1) : ""
  );
  if (state === "normal") params.delete(PARAM);
  else params.set(PARAM, state);
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash}`;
}

/**
 * The read flags one state means.
 *
 * `normal` excludes both intentions (`exclude_wanted` is the wanted half; the
 * ignored half is the read's default), `wanted` keeps only wanted rows, and
 * `ignored` asks for ignored rows *included* before keeping only them.
 */
export function sceneStateQuery(state: SceneStateFilter): {
  onlyWanted?: boolean;
  onlyIgnored?: boolean;
  excludeWanted?: boolean;
  includeIgnored?: boolean;
} {
  if (state === "wanted") return { onlyWanted: true };
  if (state === "ignored") return { onlyIgnored: true, includeIgnored: true };
  return { excludeWanted: true };
}

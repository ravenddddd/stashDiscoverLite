/**
 * Scene-list decisions that do not need the DOM or the session object.
 *
 * All four were inline in `main.ts` and read `_state` directly; taking the
 * values as arguments is what makes them testable without a Stash instance.
 */

/** The parts of a missing-scene item these decisions read. */
export interface SceneItemLike {
  endpoint?: string | null;
  box?: { endpoint?: string | null } | null;
  scene: {
    id?: string | number | null;
    code?: string | null;
    release_date?: string | null;
  };
}

export type SceneSortDirection = "ASC" | "DESC";

/**
 * Sort in place by release date, undated last in both directions.
 *
 * The box returns pages date-sorted, but multiple sources and the local cache
 * are merged, so the order has to be restored after every merge.
 */
export function sortMissingScenes<T extends SceneItemLike>(
  items: T[],
  direction: SceneSortDirection
): T[] {
  items.sort((a, b) => {
    const left = a.scene.release_date ?? "";
    const right = b.scene.release_date ?? "";
    if (!left && !right) return 0;
    if (!left) return 1;
    if (!right) return -1;
    return direction === "ASC"
      ? left.localeCompare(right)
      : right.localeCompare(left);
  });
  return items;
}

/**
 * True when the last dated scene on a page already lies outside the window.
 *
 * Box pages arrive in the fetch direction, so once the boundary date is past
 * the cutoff every later page is past it too — paging on only wastes requests.
 */
export function isBoxPageOutOfWindow(
  scenes: readonly SceneItemLike[],
  options: {
    sortDir: SceneSortDirection;
    recentCutoff: string | null;
  }
): boolean {
  for (let i = scenes.length - 1; i >= 0; i--) {
    const releaseDate = scenes[i]?.scene.release_date;
    if (!releaseDate) continue;
    if (options.sortDir === "ASC") {
    }
    return !!options.recentCutoff && releaseDate < options.recentCutoff;
  }
  return false;
}

/** `<endpoint>:<scene id>`, the key a box scene is owned by. */
export function sceneOwnershipKey(item: SceneItemLike): string {
  return `${String(item.endpoint ?? "").toLowerCase()}:${String(
    item.scene.id ?? ""
  ).toLowerCase()}`;
}

/**
 * True when the library already has this scene, by box id or by scene code.
 *
 * The code key is what catches the same release imported from a different
 * source, where the ids cannot match.
 */
export function isSceneOwned(
  item: SceneItemLike,
  owned: Record<string, unknown>
): boolean {
  if (owned[sceneOwnershipKey(item)]) return true;
  const code = item.scene.code;
  if (code) {
    return !!owned[`code:${String(code).trim().toLowerCase()}`];
  }
  return false;
}

/**
 * True when a catalog row was read as already in the library.
 *
 * `owned` is the display state `catalog.states()` attaches to a row; it wins
 * over a wanted/ignored decision, which stays in the store untouched.
 */
export function isOwnedScene(item: unknown): boolean {
  return (item as { state?: unknown } | null)?.state === "owned";
}

/**
 * The endpoint+scene identity: the same pair ownership uses, falling back
 * to `item.box.endpoint` for items built before `endpoint` was copied.
 */
export function sceneKey(item: SceneItemLike): string {
  const endpoint = item.endpoint ?? item.box?.endpoint ?? "";
  return `${String(endpoint).toLowerCase()}:${String(
    item.scene?.id ?? ""
  ).toLowerCase()}`;
}

/**
 * Scene-list decisions that do not need the DOM or the session object.
 *
 * All three were inline in `main.ts` and read `sessionState` directly; taking the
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

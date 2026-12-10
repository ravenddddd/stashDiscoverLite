/**
 * The list in the chosen order, over a window the page already holds.
 *
 * A server-paged list is ordered by the store; this is for the lists that
 * receive one page in the source's own order and re-order it locally (the
 * source search). `hot` and `relevance` keep the order they arrived in. Rows
 * with nothing to compare — no marked time, no date, no text — go last in
 * either direction, the rule the stored lists use.
 */
import type { SortChoice } from "@/config/sort";
import { shuffleRank } from "./shuffle-rank";

/** The parts of a discover item these helpers read. */
interface DiscoverSceneLike {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  details?: string | null;
  release_date?: string | null;
  duration?: number | null;
  studio?: { name?: string | null } | null;
  performers?: Array<{
    performer?: { name?: string | null } | null;
  } | null> | null;
  tags?: Array<{ name?: string | null } | null> | null;
}

interface DiscoverItemLike {
  endpoint?: string | null;
  scene?: DiscoverSceneLike | null;
  boxName?: string | null;
}

/** The stable key a local shuffle hashes (the server does the same). */
function itemKey(item: DiscoverItemLike): string {
  const scene = item.scene || {};
  return `${item.endpoint ?? ""}:${String(scene.id ?? "")}`;
}

export function sortItems<T extends DiscoverItemLike>(
  list: readonly T[],
  choice: SortChoice,
  markedAt?: (item: T) => number
): T[] {
  const out = list.slice();
  const key = choice.key;
  // Both are the order the rows arrived in: the ranking's own, and a source
  // search's relevance. Sorting them would only undo what the source did.
  if (key === "hot" || key === "relevance") return out;
  const turn = choice.dir === "asc" ? 1 : -1;
  const seed = choice.seed ?? 0;
  // The text a text key compares: the card field, empty when it has none.
  const field = (scene: DiscoverSceneLike): string => {
    switch (key) {
      case "studio":
        return String(scene.studio?.name ?? "");
      case "code":
        return String(scene.code ?? "");
      case "title":
        return String(scene.title || scene.code || "");
      default:
        return String(scene.release_date ?? "");
    }
  };

  out.sort((a, b) => {
    if (key === "random") {
      return (
        (shuffleRank(itemKey(a), seed) - shuffleRank(itemKey(b), seed)) * turn
      );
    }
    if (key === "marked") {
      const at = markedAt?.(a) ?? 0;
      const bt = markedAt?.(b) ?? 0;
      if (!at || !bt) {
        if (!at && !bt) return 0;
        return at ? -1 : 1;
      }
      return (at - bt) * turn;
    }
    if (key === "duration") {
      const av = Number(a.scene?.duration) || 0;
      const bv = Number(b.scene?.duration) || 0;
      return (av - bv) * turn;
    }
    if (key === "tag_count" || key === "performer_count") {
      const count = (item: T): number =>
        item.scene?.[key === "tag_count" ? "tags" : "performers"]?.length ?? 0;
      return (count(a) - count(b)) * turn;
    }
    const av = field(a.scene || {});
    const bv = field(b.scene || {});
    // A missing date is empty text here, so it reads last both ways.
    if (!av || !bv) {
      if (!av && !bv) return 0;
      return av ? -1 : 1;
    }
    return av.localeCompare(bv) * turn;
  });
  return out;
}

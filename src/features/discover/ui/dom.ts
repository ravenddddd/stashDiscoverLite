/**
 * The Discover page's small DOM helpers.
 *
 * Everything here is page-local and pure over the item shape. Icons are Stash's
 * Font Awesome definitions, imported from `native/stash.ts`.
 */
import type { SortChoice } from "@/config/sort";
import { localDateStr } from "@/lib/dates";
import { t } from "@/lib/i18n";

/** The parts of a discover item these helpers read. */
export interface DiscoverSceneLike {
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

export interface DiscoverItemLike {
  endpoint?: string | null;
  scene?: DiscoverSceneLike | null;
  boxName?: string | null;
}

/** The stable key a local shuffle hashes (the server does the same). */
function itemKey(item: DiscoverItemLike): string {
  const scene = item.scene || {};
  return `${item.endpoint ?? ""}:${String(scene.id ?? "")}`;
}

/** A deterministic rank for one key and seed (FNV-1a, seed mixed twice). */
function shuffleRank(key: string, seed: number): number {
  const mixed = seed >>> 0;
  let hash = (2166136261 ^ mixed) >>> 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619) >>> 0;
  }
  return Math.imul(hash ^ mixed, 16777619) >>> 0;
}

/**
 * "today" / "in 3d" — short on purpose: the badge sits on a card cover, and
 * "in 3 days" took a quarter of a 217px cover.
 */
export function daysUntilText(dstr: string): string {
  const target = new Date(`${dstr}T00:00:00`);
  const today = new Date(`${localDateStr(new Date())}T00:00:00`);
  const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (Number.isNaN(days) || days <= 0) return t("dp.daysUntil.today");
  return t("dp.daysUntil.in", { n: days });
}

/**
 * The text a search matches against. Tags are included because the performer
 * tab's Discover already matched them — the same word must not give different
 * results in the two places.
 */
export function itemHaystack(item: DiscoverItemLike): string {
  const scene = item.scene || {};
  return [
    scene.title,
    scene.code,
    scene.details,
    scene.studio?.name,
    (scene.performers || []).map((entry) => entry?.performer?.name).join(" "),
    (scene.tags || []).map((tag) => tag?.name).join(" "),
    item.boxName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/**
 * The list in the chosen order (config/sort).
 *
 * `hot` keeps the order it was given: that is the ranking's own order. The
 * other keys read the card fields; `marked` needs the decision timestamp, so
 * the caller hands the store's lookup over. Rows with no marked time go last
 * in either direction, as the server orders them.
 */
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
    // Text keys keep their empty rows last in both directions.
    if (key !== "date" && (!av || !bv)) {
      if (!av && !bv) return 0;
      return av ? -1 : 1;
    }
    return av.localeCompare(bv) * turn;
  });
  return out;
}

/** The list narrowed by a search box, matching the same haystack. */
export function filterItems<T extends DiscoverItemLike>(
  list: readonly T[],
  query: string
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return list.slice();
  return list.filter((item) => itemHaystack(item).includes(needle));
}

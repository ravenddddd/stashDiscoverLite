/**
 * The lists' sort: a page-layer choice in the address.
 *
 *   ?sort=marked&dir=asc
 *   ?sort=random&dir=desc&seed=812345
 *
 * `date` descending is the source's own order for the newest list; `hot` is
 * the ranking's. Every other key orders stored rows, so choosing one makes the
 * list read the cache (config/list-preferences derives that), and flipping the
 * date direction does the same: a source list is newest-first only.
 *
 * `random` keeps a seed while the list is on screen. Without one, every page
 * turn would shuffle the rows again; picking `random` again draws a new seed,
 * which is the reshuffle.
 *
 * The sort belongs to the list on screen, like the other page-layer filters:
 * switching views drops it and the view's default answers again. It is never
 * saved to the plugin settings.
 */
import { t } from "@/lib/i18n";
import { withParam } from "@/lib/url";

export type SortKey =
  | "date"
  | "marked"
  | "duration"
  | "studio"
  | "code"
  | "title"
  | "tag_count"
  | "performer_count"
  | "random"
  | "hot"
  /** The search mode's default: the source's own relevance order. */
  | "relevance";
export type SortDir = "asc" | "desc";

export interface SortChoice {
  key: SortKey;
  dir: SortDir;
  /** The shuffle's seed; only `random` reads it. */
  seed?: number;
}

export const DATE_DESC: SortChoice = { key: "date", dir: "desc" };
/** The ranking's own order — the source list `trending` reads. */
export const HOT_DESC: SortChoice = { key: "hot", dir: "desc" };

const KEYS: readonly SortKey[] = [
  "date",
  "marked",
  "duration",
  "studio",
  "code",
  "title",
  "tag_count",
  "performer_count",
  "random",
  "hot",
  "relevance",
];

export function isSortKey(value: unknown): value is SortKey {
  return KEYS.includes(value as SortKey);
}

/** The direction a key starts in when the reader picks it. */
export function defaultDirFor(key: SortKey): SortDir {
  return key === "studio" || key === "code" || key === "title" ? "asc" : "desc";
}

/** The source's relevance order: the search mode's default and its first key. */
export const RELEVANCE_DESC: SortChoice = { key: "relevance", dir: "desc" };

/** The order a view opens with: relevance, the ranking, or newest first. */
export function defaultSortFor(view: string): SortChoice {
  if (view === "search") return RELEVANCE_DESC;
  return view === "trending" ? HOT_DESC : DATE_DESC;
}

/** Whether a view offers this key (`hot` and `relevance` name one view each). */
export function sortAllowed(view: string, key: SortKey): boolean {
  if (key === "relevance") return view === "search";
  return key !== "hot" || view === "trending";
}

/** A new shuffle seed (never 0, which a fresh choice leaves unset). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000) + 1;
}

/** The address's page layer, or null when it names none. */
export function sortFromSearch(search: string): SortChoice | null {
  try {
    const params = new URLSearchParams(search || "");
    const raw = params.get("sort");
    if (!raw || !isSortKey(raw)) return null;
    const dir = params.get("dir");
    const seed = Number.parseInt(params.get("seed") ?? "", 10);
    return {
      key: raw,
      dir: dir === "asc" || dir === "desc" ? dir : defaultDirFor(raw),
      seed: Number.isFinite(seed) && seed > 0 ? seed : undefined,
    };
  } catch {
    // A malformed address names nothing.
    return null;
  }
}

export function sameSort(a: SortChoice, b: SortChoice): boolean {
  if (a.key !== b.key || a.dir !== b.dir) return false;
  // A new seed is a new shuffle, so it is a different sort.
  if (a.key !== "random") return true;
  return (a.seed ?? 0) === (b.seed ?? 0);
}

/** The `sort` value the backend's catalog reads take. */
export function sortToken(choice: SortChoice): string {
  return `${choice.key}-${choice.dir}`;
}

/** `url` with the sort named, or with the parameters removed for the default. */
export function withSortParams(
  url: string,
  choice: SortChoice | null,
  fallback: SortChoice
): string {
  const value = choice ?? fallback;
  const isDefault = sameSort(value, fallback);
  const seed =
    !isDefault && value.key === "random" ? String(value.seed ?? 1) : null;
  return withParam(
    withParam(
      withParam(url, "sort", isDefault ? null : value.key),
      "dir",
      isDefault ? null : value.dir
    ),
    "seed",
    seed
  );
}

/**
 * Whether this view can serve the choice from the source.
 *
 * The newest list is the source's date-descending feed, so any other order —
 * another key, or the same key reversed — is a stored-rows read. The ranking
 * is `hot` either way: reversing stored ranks needs no source page, and no
 * other key is the ranking at all.
 */
export function sortNeedsCache(view: string, choice: SortChoice): boolean {
  if (view === "trending") return choice.key !== "hot";
  if (view === "newest") return sortToken(choice) !== sortToken(DATE_DESC);
  return false;
}

/** One entry of the sort control: a native message id, or a plugin label. */
export interface SortOptionView {
  value: SortKey;
  messageID?: string;
  label?: string;
}

/**
 * The keys a view's sort control offers.
 *
 * The keys Stash itself knows describe themselves with the host's message id;
 * `marked` and `hot` are the plugin's, and only they need a label of ours.
 */
export function sortOptions(view: string): SortOptionView[] {
  const keys: SortKey[] =
    view === "trending"
      ? [
          "hot",
          "random",
          "date",
          "marked",
          "duration",
          "studio",
          "code",
          "title",
          "tag_count",
          "performer_count",
        ]
      : view === "search"
        ? [
            // The window arrives in the source's relevance order; every
            // other key reorders what the window already holds.
            "relevance",
            "random",
            "date",
            "marked",
            "duration",
            "studio",
            "code",
            "title",
            "tag_count",
            "performer_count",
          ]
        : [
            "random",
            "date",
            "marked",
            "duration",
            "studio",
            "code",
            "title",
            "tag_count",
            "performer_count",
          ];
  return keys.map((key) =>
    key === "marked" || key === "hot" || key === "relevance"
      ? { value: key, label: t(`sdl.filter.sort.${key}`) }
      : // Stash words most keys with the id of the same name; its scene list
        // calls the studio code `scene_code`.
        { value: key, messageID: key === "code" ? "scene_code" : key }
  );
}

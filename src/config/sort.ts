/**
 * The lists' sort: a page-layer choice in the address.
 *
 *   ?sort=marked&dir=asc
 *   ?sort=random&dir=desc&seed=812345
 *
 * `date` descending is the source's own order for the newest list; `hot` is
 * the ranking's. Every other key orders stored rows, so choosing one makes the
 * list read the cache: `sortNeedsCache` here and `searchNeedsCache` in
 * `config/search` say so, and `features/core/data/base` turns that into the
 * read. Flipping the date direction does the same: a source list is
 * newest-first only.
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

/** Every key a list may be ordered by, in the page's own vocabulary. */
const SORT_KEYS = [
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
  /** The search mode's default: the source's own relevance order. */
  "relevance",
] as const;
export type SortKey = (typeof SORT_KEYS)[number];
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

export function isSortKey(value: unknown): value is SortKey {
  return (SORT_KEYS as readonly unknown[]).includes(value);
}

/** The direction a key starts in when the reader picks it. */
export function defaultSortDir(key: SortKey): SortDir {
  return key === "studio" || key === "code" || key === "title" ? "asc" : "desc";
}

/** The source's relevance order: the search mode's default and its first key. */
const RELEVANCE_DESC: SortChoice = { key: "relevance", dir: "desc" };

/** The order a view opens with: relevance, the ranking, or newest first. */
export function defaultSortFor(view: string): SortChoice {
  if (view === "search") return RELEVANCE_DESC;
  return view === "trending" ? HOT_DESC : DATE_DESC;
}

/** Whether a view offers this key (`hot` and `relevance` name one view each). */
export function sortAllowed(
  view: string,
  key: SortKey,
  tab?: string | null
): boolean {
  if (key === "relevance") return view === "search";
  // The ranking's own order: the trending view, and the performer page's hot
  // tab (not the page's other tabs, which do not offer it).
  if (key === "hot")
    return view === "trending" || (view === "performerFilter" && tab === "hot");
  return true;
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
      dir: dir === "asc" || dir === "desc" ? dir : defaultSortDir(raw),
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
  if (view === "newest")
    return choice.key !== DATE_DESC.key || choice.dir !== DATE_DESC.dir;
  return false;
}

/**
 * One entry of a sort control.
 *
 * Shared by the toolbar prop, the list binding and the performer list's own
 * options, which is why `value` is a plain string: the scene lists build
 * theirs from `SortKey`, the performer list has keys of its own.
 */
export interface SortOptionView {
  value: string;
  messageID?: string;
  label?: string;
  /**
   * Whether the key is the plugin's, not one of Stash's. The menu draws the
   * Discover glyph beside it so the two vocabularies are told apart.
   */
  plugin?: boolean;
}

/** Stash's catalog key for each sort it names; the plugin's keys have labels. */
type StashSortKey = Exclude<SortKey, "marked" | "hot" | "relevance">;
const SORT_MESSAGE_KEYS: Record<StashSortKey, string> = {
  random: "native.random",
  date: "native.date",
  duration: "native.duration",
  studio: "native.studio",
  code: "native.scene_code",
  title: "native.title",
  tag_count: "native.tag_count",
  performer_count: "native.performer_count",
};

/** The keys every scene list offers; the ranking and the search prepend one. */
const BASE_SORT_KEYS: readonly SortKey[] = [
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

/**
 * The keys a view's sort control offers.
 *
 * The keys Stash itself knows describe themselves with the host's message id;
 * `marked`, `hot` and `relevance` are the plugin's, and only they need a label
 * of ours.
 */
export function sortOptions(view: string): SortOptionView[] {
  const keys: SortKey[] =
    view === "trending"
      ? ["hot", ...BASE_SORT_KEYS]
      : view === "search"
        ? [
            // The window arrives in the source's relevance order; every
            // other key reorders what the window already holds.
            "relevance",
            ...BASE_SORT_KEYS,
          ]
        : [...BASE_SORT_KEYS];
  return keys.map((key) => {
    if (key === "marked") {
      // The one plugin key a list of Stash's own keys carries: the glyph says
      // whose order this is. `hot` and `relevance` stay plain — the views they
      // lead are already the plugin's own.
      return { value: key, label: t("sdl.filter.sort.marked"), plugin: true };
    }
    if (key === "hot" || key === "relevance") {
      return { value: key, label: t(`sdl.filter.sort.${key}`) };
    }
    return { value: key, messageID: SORT_MESSAGE_KEYS[key] };
  });
}

/**
 * The performers list's address codec.
 *
 *   /performers?mode=local|co|hot|cached&q=…&sort=name&dir=asc&p=2
 *
 * Reading and writing the mode, the sort and the shuffle seed. The vocabulary
 * and its defaults live in `config/performer-list.ts`; the labels come from
 * Stash's own words (`native.*`), so the control reads like the native list.
 */
import { PERFORMER_SORTS, PERFORMER_SOURCES } from "@/config/performer-list";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-list";
import type { SortOptionView } from "@/config/sort";
import { t } from "@/lib/i18n";
import { withParam } from "@/lib/url";

function isPerformerSource(value: unknown): value is PerformerSource {
  return (PERFORMER_SOURCES as readonly string[]).includes(String(value ?? ""));
}

/** This list's addressing, or null when the address names none. */
export function performerSourceFromSearch(
  search: string
): PerformerSource | null {
  try {
    const value = new URLSearchParams(search || "").get("mode");
    return isPerformerSource(value) ? value : null;
  } catch {
    return null;
  }
}

/** The sort control's value and direction, or null when the address names none. */
export function performerSortFromSearch(search: string): {
  key: PerformerSortKey;
  dir: PerformerSortDir;
} | null {
  try {
    const params = new URLSearchParams(search || "");
    const raw = params.get("sort");
    if (raw === null) return null;
    const key = (PERFORMER_SORTS as readonly string[]).includes(raw)
      ? (raw as PerformerSortKey)
      : "";
    const dir = params.get("dir");
    return {
      key,
      dir: dir === "desc" ? "desc" : "asc",
    };
  } catch {
    return null;
  }
}

/**
 * The sort keys the toolbar offers.
 *
 * Every label but the natural order is Stash's own word for the same sort, so
 * the toolbar says what the native performer list says in every language.
 * `scenes`/`newest` keep their plugin keys in the address but read as the
 * native `scene_count`/`latest_scene`.
 */
const SORT_MESSAGE_IDS: Record<Exclude<PerformerSortKey, "">, string> = {
  name: "native.name",
  scenes: "native.scene_count",
  newest: "native.latest_scene",
  random: "native.random",
  birthdate: "native.birthdate",
  height: "native.height",
  measurements: "native.measurements",
  career_start: "native.career_start",
  career_end: "native.career_end",
};

export function performerSortOptions(): SortOptionView[] {
  return PERFORMER_SORTS.map((key) => ({
    value: key,
    label: key === "" ? t("sdl.general.default") : t(SORT_MESSAGE_IDS[key]),
  }));
}

/** The `random` sort's seed, or null when the address names none. */
export function performerSeedFromSearch(search: string): number | null {
  try {
    const raw = new URLSearchParams(search || "").get("seed");
    if (!raw || !/^\d+$/.test(raw)) return null;
    return Number(raw);
  } catch {
    return null;
  }
}

/** `url` with the shuffle seed named, or removed when there is none. */
export function withPerformerSeedParam(
  url: string,
  seed: number | null
): string {
  return withParam(url, "seed", seed === null ? null : String(seed));
}

/** `url` with the list named. */
export function withPerformerModeParam(
  url: string,
  source: PerformerSource
): string {
  return withParam(url, "mode", source);
}

/** `url` with the sort named, or both parameters removed for the natural order. */
export function withPerformerSortParams(
  url: string,
  key: PerformerSortKey,
  dir: PerformerSortDir
): string {
  return withParam(
    withParam(url, "sort", key || null),
    "dir",
    key ? dir : null
  );
}

/**
 * The saved answers the lists open with: the release window, the library
 * half, the scene state and the performer filter.
 *
 * Each has two layers, highest first:
 *   page    — the list's own choice (a criterion): this page only
 *   default — the plugin setting, the saved answer
 *
 * The page layer lives in the address as a criterion, as Stash's own list
 * filters do: a reload, a link or the back button reproduces the same list,
 * and leaving the page forgets the choice.
 */
import { settingDefault, settingJson } from "@/config/settings-registry";
import {
  PERFORMER_LIBRARY_VALUES,
  performerFilterShape,
  type PerformerFilter,
} from "@/config/performer-filter";
import { GENDER_VALUES } from "@/data/gender";
import {
  normalizeSceneState,
  SCENE_STATE_VALUES,
  type SceneStateFilter,
} from "@/config/scene-state";

/** The saved scene filter, as the three criteria's value sets. */
export interface SceneFilterValues {
  /** The released criterion's values; empty means both ends. */
  released: string[];
  /** The scene_state criterion's values; empty means every state. */
  scene_state: string[];
  /** The library criterion's values; empty means both halves. */
  library: string[];
}

/** The values the current lists know; an old save cannot add another. */
const RELEASED_VALUES = ["released", "upcoming"] as const;
const SCENE_LIBRARY_VALUES = ["owned", "missing"] as const;

/**
 * The lists' opening filter, from the `sceneFilter` setting.
 *
 * The value is the filter's own parameters: the three criterion value sets a
 * list would otherwise carry in its address. The registry default is the
 * plugin's own answer — released only, normal scenes, the library's own rows
 * left out.
 */
export function sceneFilterValues(
  settings: Record<string, unknown> | null | undefined
): SceneFilterValues {
  const saved = settingJson<
    Partial<{
      released: string[];
      scene_state: string[];
      library: string[];
    }>
  >(settings, "sceneFilter");
  const fallback = settingDefault("sceneFilter") as Record<string, unknown>;
  // A field the save does not name — an older save, or a caller writing only
  // the entry it changed — answers with the registry's value. An empty list
  // still means "no criterion", as the lists encode it.
  const rawOf = (values: unknown, key: string): unknown =>
    values === undefined ? fallback[key] : values;
  const pick = (
    values: unknown,
    key: string,
    known: readonly string[]
  ): string[] => {
    const raw = rawOf(values, key);
    return Array.isArray(raw)
      ? raw.map(String).filter((value) => known.includes(value))
      : [];
  };
  const rawStates = rawOf(saved?.scene_state, "scene_state");
  return {
    released: pick(saved?.released, "released", RELEASED_VALUES),
    scene_state: Array.isArray(rawStates)
      ? rawStates
          .map((value) => normalizeSceneState(String(value)))
          .filter((value) =>
            (SCENE_STATE_VALUES as readonly string[]).includes(value)
          )
      : [],
    library: pick(saved?.library, "library", SCENE_LIBRARY_VALUES),
  };
}

/** The released switch's value: released only, or both ends. */
export function releasedOnlyOf(values: readonly string[]): boolean {
  return values.includes("released") && !values.includes("upcoming");
}

/** The owned switch's value: both halves, or the source's rows only. */
export function sceneLibraryIncluded(values: readonly string[]): boolean {
  return values.length === 0 || values.includes("owned");
}

/** The state the one-value control draws; null when every state shows. */
export function sceneStateOf(
  values: readonly string[]
): SceneStateFilter | null {
  return (values[0] as SceneStateFilter | undefined) ?? null;
}

/** The saved performer filter, as the two criteria's value sets. */
interface PerformerFilterValues {
  /** The gender criterion's values; empty means no gender criterion. */
  gender: string[];
  /** The library criterion's values; empty means both halves. */
  library: string[];
}

/**
 * The performers view's opening filter, from the `performerFilter` setting.
 *
 * The value is the filter's own parameters, not a second model: the two
 * criterion value sets the list would otherwise carry in its address. Values
 * the current lists do not know are dropped, so an old save cannot smuggle a
 * criterion the dialog no longer offers.
 */
export function performerFilterValues(
  settings: Record<string, unknown> | null | undefined
): PerformerFilterValues {
  const saved = settingJson<Partial<PerformerFilterValues>>(
    settings,
    "performerFilter"
  );
  const fallback = settingDefault("performerFilter") as Record<string, unknown>;
  // A field the save does not name answers with the registry's value.
  const pick = (
    values: unknown,
    key: string,
    known: readonly string[]
  ): string[] => {
    const raw = values === undefined ? fallback[key] : values;
    return Array.isArray(raw)
      ? raw.map(String).filter((value) => known.includes(value))
      : [];
  };
  return {
    gender: pick(saved?.gender, "gender", GENDER_VALUES),
    library: pick(saved?.library, "library", PERFORMER_LIBRARY_VALUES),
  };
}

/** The saved values as the toolbar's three-button shape. */
export function savedPerformerShape(
  settings: Record<string, unknown> | null | undefined
): PerformerFilter {
  const values = performerFilterValues(settings);
  return performerFilterShape(values.gender, values.library);
}

/**
 * The toolbar's one-value quick controls, against the filter the dialog wrote.
 *
 * A quick button draws one value (the scene state, a released switch, the
 * gender bucket); the dialog and the sidebar can write shapes it cannot draw —
 * two states at once, an excluded gender, an unreleased-only window. Such a
 * control freezes instead of lying: it keeps showing the last value it could
 * draw (or the saved default on the first paint), takes a frozen style, and a
 * press writes that shown value back, which repairs the filter into a shape it
 * can draw again.
 */
import { isSceneState, type SceneStateFilter } from "@/config/scene-state";
import type { PerformerGender } from "@/config/performer-filter";
import { genderBucketOf, genderValuesOf } from "@/config/performer-filter";
import {
  releasedOnlyOf,
  sceneFilterValues,
  sceneLibraryIncluded,
  sceneStateOf,
  type SceneFilterValues,
} from "@/config/list-preferences";
import { CriterionModifier } from "@/native/models/list-filter/types";
import type { MultiStringCriterion } from "@/native/models/list-filter/criteria/criterion";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { React } from "@/ui/react";
import { filterFromPage } from "./host";

export interface QuickValue<T> {
  /** What the control draws, and what a frozen press writes back. */
  value: T;
  frozen: boolean;
}

/** The value a criterion holds and whether the control can draw it. */
export interface QuickShape<T> {
  value: T;
  representable: boolean;
}

/** The last value the control could draw, or the saved default. */
export function useQuickValue<T>(
  shape: QuickShape<T>,
  fallback: T
): QuickValue<T> {
  const last = React.useRef<T | null>(null);
  if (shape.representable) last.current = shape.value;
  return {
    value: shape.representable ? shape.value : (last.current ?? fallback),
    frozen: !shape.representable,
  };
}

interface CriterionShape {
  present: boolean;
  includes: boolean;
  values: string[];
}

/** A criterion's modifier and values, or an absent/oddly shaped one. */
function criterionShape(model: ListFilterModel, type: string): CriterionShape {
  const criterion = model.criteria.find(
    (entry) => entry.criterionOption.type === type
  ) as MultiStringCriterion | undefined;
  if (!criterion) return { present: false, includes: true, values: [] };
  return {
    present: true,
    includes: criterion.modifier === CriterionModifier.Includes,
    values: Array.isArray(criterion.value) ? [...criterion.value] : [],
  };
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length && left.every((one) => right.includes(one))
  );
}

const RELEASED = new Set(["released", "upcoming"]);
const OWNED = new Set(["owned", "missing"]);
const LIBRARY = new Set(["local", "remote"]);

/** The state button: one state, or no button (a cleared list). */
export function sceneStateShape(
  model: ListFilterModel,
  fallback: SceneStateFilter,
  seeded: boolean
): QuickShape<SceneStateFilter | null> {
  const shape = criterionShape(model, "scene_state");
  const values = shape.values;
  const known = values.every(isSceneState);
  // No criterion is "every state", a shape the one-value control cannot
  // draw: on a seeded (or cleared) list it freezes on the last state it drew
  // — the saved default before any press — instead of disappearing. A list
  // that has not been seeded yet opens on the saved default as usual.
  if (!shape.present) {
    return { value: fallback, representable: !seeded };
  }
  // An empty criterion is a cleared list: no filter, so the control freezes.
  if (!values.length) return { value: fallback, representable: false };
  const representable = shape.includes && known && values.length === 1;
  const value = (values[0] as SceneStateFilter | undefined) ?? fallback;
  return { value, representable };
}

/** The released switch: both ends, or released only. */
export function releasedShape(model: ListFilterModel): QuickShape<boolean> {
  const shape = criterionShape(model, "released");
  const values = shape.values;
  const known = values.every((value) => RELEASED.has(value));
  // Upcoming-only is the one shape the switch cannot draw: it would read as
  // "both ends" while the list hides every released scene.
  const representable =
    !shape.present ||
    (shape.includes &&
      known &&
      (values.includes("released") || !values.length));
  const value = values.length
    ? values.includes("released") && !values.includes("upcoming")
    : false;
  return { value, representable };
}

/** The owned switch: both halves, or missing only. */
export function ownedShape(model: ListFilterModel): QuickShape<boolean> {
  const shape = criterionShape(model, "library");
  const values = shape.values;
  const known = values.every((value) => OWNED.has(value));
  // Owned-only is the shape the switch cannot draw: it reads as "both" while
  // every missing row is hidden.
  const ownedOnly = values.includes("owned") && !values.includes("missing");
  const representable =
    !shape.present || (shape.includes && known && !ownedOnly);
  const value = !(values.length === 1 && values[0] === "missing");
  return { value, representable };
}

export interface GenderQuickValue {
  gender: PerformerGender;
  trans: boolean;
}

/** The gender pair: the six buckets the two buttons can draw. */
export function genderShape(
  model: ListFilterModel
): QuickShape<GenderQuickValue> {
  const shape = criterionShape(model, "gender");
  const values = shape.values;
  const value = values.length
    ? genderBucketOf(values)
    : { gender: "both" as const, trans: true };
  const representable =
    !shape.present ||
    (shape.includes &&
      sameSet(values, genderValuesOf(value.gender, value.trans)));
  return { value, representable };
}

/** The three scene-list quick controls, read from one criteria model. */
interface SceneQuickShapes {
  released: QuickShape<boolean>;
  sceneState: QuickShape<SceneStateFilter | null>;
  owned: QuickShape<boolean>;
}

export function sceneQuickShapes(
  model: ListFilterModel,
  stateFallback: SceneStateFilter,
  seeded: boolean
): SceneQuickShapes {
  return {
    released: releasedShape(model),
    sceneState: sceneStateShape(model, stateFallback, seeded),
    owned: ownedShape(model),
  };
}

/** The criteria's quick values, as the toolbar and the dialog read them. */
export interface SceneQuickFilters {
  /** The criteria as a filter model, ready to apply back. */
  model: ListFilterModel;
  /** The saved preferences the controls fall back to. */
  defaults: SceneFilterValues;
  /** Whether the address names criteria of its own. */
  seeded: boolean;
  released: QuickValue<boolean>;
  sceneState: QuickValue<SceneStateFilter | null>;
  owned: QuickValue<boolean>;
}

/**
 * The criteria's quick values for one surface.
 *
 * The caller supplies where its criteria and search live and whether the
 * address named them; the settings are the values a frozen control falls back
 * to. The hook lives here so a page-bound surface and the injected tab build
 * the same shapes, not two copies of the same rules.
 */
export function useSceneQuickFiltersFor(input: {
  criteria: readonly string[];
  search: string;
  settings: Record<string, unknown> | null | undefined;
  seeded: boolean;
}): SceneQuickFilters {
  const model = filterFromPage(
    { criteria: input.criteria, search: input.search },
    FilmListFilterOptions
  );
  const defaults = sceneFilterValues(input.settings ?? {});
  const stateDefault = sceneStateOf(defaults.scene_state) ?? "normal";
  const shapes = sceneQuickShapes(model, stateDefault, input.seeded);
  const released = useQuickValue(
    shapes.released,
    releasedOnlyOf(defaults.released)
  );
  const sceneState = useQuickValue(shapes.sceneState, stateDefault);
  const owned = useQuickValue(
    shapes.owned,
    sceneLibraryIncluded(defaults.library)
  );
  return {
    model,
    defaults,
    seeded: input.seeded,
    released,
    sceneState,
    owned,
  };
}

/** The performer library switch: both, or remote only. */
export function performerLibraryShape(
  model: ListFilterModel
): QuickShape<boolean> {
  const shape = criterionShape(model, "library");
  const values = shape.values;
  const known = values.every((value) => LIBRARY.has(value));
  // Local-only is the shape the switch cannot draw: it reads as "both" while
  // every remote performer is hidden.
  const localOnly = values.includes("local") && !values.includes("remote");
  const representable =
    !shape.present || (shape.includes && known && !localOnly);
  const value = !values.length || values.includes("local");
  return { value, representable };
}

/**
 * Criterion mutation helpers, over any list's model.
 *
 * Two shapes. The multi-value criteria (the release window, the scene state,
 * the library switch, the cache scope) hold a set of values, where an empty
 * set is "both" and the criterion is dropped. The object criteria
 * (performers, studios, tags) hold ids, where removing one keeps the rest and
 * the caller decides whether the criterion still holds. The performers filter
 * and the scenes lists both edit the same shapes, so the rules live here.
 */
import {
  MultiStringCriterion,
  type ObjectsCriterion,
} from "@/native/filter/criterion";
import type { CriterionType } from "@/native/filter/types";
import type { ListFilterModel } from "@/native/filter/filter";

/** The values a multi-value criterion currently holds. */
export function multiValuesOf(
  model: ListFilterModel,
  type: CriterionType
): string[] {
  const criterion = model.criteria.find(
    (entry) => entry.criterionOption.type === type
  ) as MultiStringCriterion | undefined;
  return criterion?.value ?? [];
}

/** The model with a multi-value criterion set, or removed when empty. */
export function setMultiValues(
  model: ListFilterModel,
  type: CriterionType,
  values: string[]
): ListFilterModel {
  const next = model.clone();
  const rest = next.criteria.filter(
    (criterion) => criterion.criterionOption.type !== type
  );
  if (!values.length) {
    next.criteria = rest;
    return next;
  }
  const criterion = next.makeCriterion(type) as MultiStringCriterion;
  criterion.value = [...values];
  next.criteria = [...rest, criterion];
  return next;
}

export function releasedValuesOf(model: ListFilterModel): string[] {
  return multiValuesOf(model, "released");
}

export function setReleasedValues(
  model: ListFilterModel,
  values: string[]
): ListFilterModel {
  return setMultiValues(model, "released", values);
}

export function sceneStateValuesOf(model: ListFilterModel): string[] {
  return multiValuesOf(model, "scene_state");
}

export function setSceneStateValues(
  model: ListFilterModel,
  values: string[]
): ListFilterModel {
  return setMultiValues(model, "scene_state", values);
}

/** The library values: missing, owned, or both when none is picked. */
export function libraryValuesOf(model: ListFilterModel): string[] {
  return multiValuesOf(model, "library");
}

export function setLibraryValues(
  model: ListFilterModel,
  values: string[]
): ListFilterModel {
  return setMultiValues(model, "library", values);
}

/**
 * Whether owned rows are in the list. Only an explicit "missing" excludes
 * them; no criterion is both, as the sidebar's checkboxes read it.
 */
export function includeOwnedOf(model: ListFilterModel): boolean {
  const values = libraryValuesOf(model);
  return !(values.length === 1 && values[0] === "missing");
}

/** The quick toggle: on is both halves, off is the missing half only. */
export function setIncludeOwned(
  model: ListFilterModel,
  include: boolean
): ListFilterModel {
  return setLibraryValues(model, include ? [] : ["missing"]);
}

/** Whether the model asks for the stored rows only. */
export function cachedOnlyOf(model: ListFilterModel): boolean {
  return multiValuesOf(model, "cache").includes("cached");
}

/** The model with the cache-only criterion set, or removed when off. */
export function setCachedOnly(
  model: ListFilterModel,
  cached: boolean
): ListFilterModel {
  return setMultiValues(model, "cache", cached ? ["cached"] : []);
}

/**
 * The criterion with one selected id taken out.
 *
 * The sidebar used to drop the whole criterion when a reader unselected one of
 * several entities — the reported bug. This is that rule on its own, with no
 * React around it, so it can be pinned by a test; whether the criterion
 * survives is the caller's question (`isValid`), exactly as native splits it.
 */
export function withoutSelection(
  criterion: ObjectsCriterion,
  id: string,
  exclude: boolean
): ObjectsCriterion {
  const next = criterion.clone() as ObjectsCriterion;
  if (exclude) {
    next.value.excluded = (next.value.excluded ?? []).filter(
      (entry) => entry.id !== id
    );
  } else {
    next.value.items = next.value.items.filter((entry) => entry.id !== id);
  }
  return next;
}

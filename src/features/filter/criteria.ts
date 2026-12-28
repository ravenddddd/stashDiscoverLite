/**
 * Multi-value criterion helpers, over any list's model.
 *
 * The release window, the scene state, the library switch and the cache scope
 * are the same shape: a set of values, where an empty set is "both" and the
 * criterion is dropped. The performers filter and the scenes lists both edit
 * them, so the read/write pair lives here rather than in either one. The
 * object criteria's selection rule lives with the labeled-id port
 * (`native/filter/LabeledIdFilter`).
 */
import { normalizeSceneStates } from "@/config/scene-state";
import { MultiStringCriterion } from "@/native/models/list-filter/criteria/criterion";
import type { CriterionType } from "@/native/models/list-filter/types";
import type { ListFilterModel } from "@/native/models/list-filter/filter";

/** The values a multi-value criterion holds, or undefined when it is absent. */
export function criterionValuesOf(
  model: ListFilterModel,
  type: CriterionType
): string[] | undefined {
  const criterion = model.criteria.find(
    (entry) => entry.criterionOption.type === type
  ) as MultiStringCriterion | undefined;
  return criterion?.value;
}

/** The values a multi-value criterion currently holds. */
export function multiValuesOf(
  model: ListFilterModel,
  type: CriterionType
): string[] {
  return criterionValuesOf(model, type) ?? [];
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

export function setReleasedValues(
  model: ListFilterModel,
  values: string[]
): ListFilterModel {
  return setMultiValues(model, "released", values);
}

export function setSceneStateValues(
  model: ListFilterModel,
  values: string[]
): ListFilterModel {
  return setMultiValues(model, "scene_state", values);
}

/** Rewrites the pre-1.1 `ignored` value in the model's scene state criterion. */
export function normalizeSceneStateCriterion(model: ListFilterModel): void {
  const criterion = model.criteria.find(
    (entry) => entry.criterionOption.type === "scene_state"
  ) as MultiStringCriterion | undefined;
  if (!criterion || !Array.isArray(criterion.value)) return;
  criterion.value = normalizeSceneStates(criterion.value);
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

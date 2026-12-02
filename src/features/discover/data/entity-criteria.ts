/**
 * The entity pages' window and scene state, as criteria.
 *
 * A performer, studio or tag page reads one entity's works; like every other
 * list, its window and state are criteria, so the toolbar buttons, the dialog
 * and the sidebar edit the same entries. An address that names neither seeds
 * them from the session pick and the setting, the way the scenes lists open;
 * a link that names one keeps it and only the missing entry is filled.
 *
 * The release window's absent criterion is both ends — the list drops the
 * entry rather than writing its two values — so a seeded copy carries no
 * `released` entry when the reader includes pre-orders, exactly as the scenes
 * lists encode it.
 */
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import type { ListFilterModel } from "@/native/filter/filter";
import { criteriaValuesOf, filterFromPage } from "@/ui/scene-filter/host";
import {
  setReleasedValues,
  setSceneStateValues,
} from "@/ui/scene-filter/criteria";

/** The model with the two entries present, from the effective choices. */
export function seedEntityCriteriaModel(
  model: ListFilterModel,
  includeUpcoming: boolean,
  sceneState: string
): ListFilterModel {
  let next = model;
  if (criteriaValuesOf(next, "released") === undefined) {
    next = setReleasedValues(next, includeUpcoming ? [] : ["released"]);
  }
  if (criteriaValuesOf(next, "scene_state") === undefined) {
    next = setSceneStateValues(next, [sceneState]);
  }
  return next;
}

/** The address entries for an entity page's criteria. */
export function seedEntityCriteriaValues(
  criteria: readonly string[],
  includeUpcoming: boolean,
  sceneState: string
): string[] {
  return seedEntityCriteriaModel(
    filterFromPage({ criteria }, FilmListFilterOptions),
    includeUpcoming,
    sceneState
  ).criteriaQueryParams();
}

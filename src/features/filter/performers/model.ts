/**
 * The performers view's filter model — the scenes page's stack with a
 * performer's own criterion set.
 *
 * The ported model, dialog, chips, sidebar and criterion editors are shared;
 * what differs is the option list: name, country, birth date, the catalog's
 * work count, the gender bucket and the library. Gender is Stash's own
 * multi-value criterion, kept in `./gender` with the host's words; the dialog
 * draws a checkbox list and the sidebar the native option list. The toolbar's
 * quick buttons write the same criteria, so there is one filter with two ways
 * into it.
 */
import {
  BooleanCriterionOption,
  CountryCriterionOption,
  createDateCriterionOption,
  createNullableNumberCriterionOption,
  createNumberCriterionOption,
  createStringCriterionOption,
  ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/models/list-filter/criteria/criterion";
import { StatusCriterionOption } from "../state/model";
import { ListFilterModel } from "@/native/models/list-filter/filter";
import { ListFilterOptions } from "@/native/models/list-filter/filter-options";
import {
  ReleasedCriterionOption,
  SceneStateCriterionOption,
} from "@/native/models/list-filter/scenes";
import { CriterionModifier } from "@/native/models/list-filter/types";
import { normalizeSceneStateCriterion } from "../criteria";
import {
  performerFilterValues,
  sceneFilterValues,
  type SceneFilterValues,
} from "@/config/list-preferences";
import { PERFORMER_LIBRARY_VALUES } from "@/config/performer-filter";
import { multiValuesOf, setMultiValues } from "../criteria";
import { GenderCriterionOption } from "./gender";
import { filterToPage } from "../host";

/**
 * The two scene-set filters are the scenes list's own (`scene-options`),
 * imported above: they choose which scenes feed the performer aggregation,
 * not an attribute of the performer row. The library switch is a set of the
 * same shape but a performer's own answers (in the library or not).
 */

/** The library switch as the same kind of set: local, remote, or both. */
const PerformerLibraryCriterionOption = new ModifierCriterionOption({
  messageID: "sdl.filter.library",
  ownLabel: "sdl.filter.library",
  type: "library",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...PERFORMER_LIBRARY_VALUES],
  optionLabels: {
    local: "sdl.filter.library.owned",
    remote: "sdl.filter.library.missing",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

/**
 * The performer list's criteria.
 *
 * The first block is Stash's card-field set; the second is the source
 * profile's page-only fields, which the crawl stores with every scene (see
 * `backend/services/queries.py`). Their names, option types and modifiers
 * mirror `models/list-filter/performers.ts` in native Stash: the enum-backed
 * strings are title-cased, measurements and body modifications are composed
 * the way Stash composes them, career start/end stay date criteria even
 * though the source only knows the year, and height keeps the `height`
 * message id over a `height_cm` value. The scene filter's entity pickers do
 * not apply here — a performer row carries no studio or tag list of its own
 * in this store.
 */
export const PerformerListFilterOptions = new ListFilterOptions([
  createStringCriterionOption("name"),
  createStringCriterionOption("aliases"),
  ReleasedCriterionOption,
  SceneStateCriterionOption,
  createStringCriterionOption("disambiguation"),
  CountryCriterionOption,
  createNullableNumberCriterionOption("height_cm", "height"),
  createNullableNumberCriterionOption("birth_year"),
  createNullableNumberCriterionOption("death_year"),
  createNullableNumberCriterionOption("age"),
  createStringCriterionOption("ethnicity"),
  createStringCriterionOption("hair_color"),
  createStringCriterionOption("eye_color"),
  createStringCriterionOption("measurements"),
  createStringCriterionOption("fake_tits"),
  createStringCriterionOption("tattoos"),
  createStringCriterionOption("piercings"),
  createDateCriterionOption("birthdate"),
  createDateCriterionOption("death_date"),
  createDateCriterionOption("career_start"),
  createDateCriterionOption("career_end"),
  createNumberCriterionOption("scene_count"),
  new BooleanCriterionOption("favourite", "filter_favorites"),
  createStringCriterionOption("stash_id"),
  StatusCriterionOption,
  GenderCriterionOption,
  PerformerLibraryCriterionOption,
]);

/**
 * The criteria as the store reads them.
 *
 * The quick buttons and the dialog/sidebar both write these criteria, so the
 * criteria are the whole filter: nothing is seeded beside them.
 */
export function performerFilterInput(
  criteria: readonly string[]
): Record<string, unknown> | undefined {
  if (!criteria.length) return undefined;
  const model = new ListFilterModel(PerformerListFilterOptions);
  // The bare `c=` marker is not a criterion; a cleared list answers with no
  // performer filter.
  model.configureCriteria(criteria.filter((value) => value));
  normalizeSceneStateCriterion(model);
  return model.criteria.length ? model.makeFilter() : undefined;
}

/** Whether the library's own performers are included (the quick button). */
export function libraryIncludedOf(model: ListFilterModel): boolean {
  const values = multiValuesOf(model, "library");
  // No criterion is "both"; only a remote-only set excludes the library.
  return values.length === 0 || values.includes("local");
}

/**
 * The criteria the saved preferences describe: the page's opening filter and
 * the filter a freshly opened list tab starts from.
 */
export function defaultPerformerCriteria(
  settings: Record<string, unknown> | null | undefined,
  options: {
    libraryLocked?: boolean;
    sceneDefaults?: SceneFilterValues;
  } = {}
): string[] {
  const values = performerFilterValues(settings);
  const sceneDefaults = options.sceneDefaults ?? sceneFilterValues(settings);
  let model = new ListFilterModel(PerformerListFilterOptions);
  // The saved values are the criteria themselves: empty is the neutral answer
  // (every gender, both halves), which is the absence of the criterion.
  model = setMultiValues(model, "gender", values.gender);
  // A list whose rows are all library records has nothing for the library
  // switch to answer; the "missing" default would empty it.
  if (!options.libraryLocked) {
    model = setMultiValues(model, "library", values.library);
  }
  // The scene-set criteria are the scene filter's saved values, the same the
  // scene lists open with.
  model = setMultiValues(model, "released", sceneDefaults.released);
  model = setMultiValues(model, "scene_state", sceneDefaults.scene_state);
  return filterToPage(model).criteria;
}

/** The model with the library criterion set from the quick button. */
export function setLibraryFilter(
  model: ListFilterModel,
  include: boolean
): ListFilterModel {
  // Both places is the absence of the criterion; only a remote-only set is
  // written.
  return setMultiValues(model, "library", include ? [] : ["remote"]);
}

/** The criterion dropped entirely (the local list has nothing to answer). */
export function removeLibraryFilter(model: ListFilterModel): ListFilterModel {
  return setMultiValues(model, "library", []);
}

/**
 * The performers view's filter model — the scenes page's stack with a
 * performer's own criterion set.
 *
 * The ported model, dialog, chips, sidebar and criterion editors are shared;
 * what differs is the option list: name, country, birth date, the catalog's
 * work count, the gender bucket and the library. Gender is Stash's own
 * multi-value criterion, so the dialog draws a checkbox list and the sidebar
 * the native option list. The toolbar's quick buttons write the same
 * criteria, so there is one filter with two ways into it.
 */
import {
  BooleanCriterionOption,
  CountryCriterionOption,
  Criterion,
  CriterionOption,
  createDateCriterionOption,
  createNullableNumberCriterionOption,
  createNumberCriterionOption,
  createStringCriterionOption,
  type Intl as CriterionIntl,
  ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/filter/criterion";
import {
  STATE_VALUES,
  type StateSelection,
} from "@/features/entity/state-filter-model";
import { stateSelectionLabel } from "@/features/entity/state-filter-tags";
import { tn } from "@/lib/i18n";
import { ListFilterModel } from "@/native/filter/filter";
import { ListFilterOptions } from "@/native/filter/filter-options";
import { CriterionModifier } from "@/native/filter/types";
import {
  allowedGenders,
  defaultPerformerFilter,
  type PerformerGender,
} from "@/config/performer-filter";

/**
 * Stash's gender spellings, exactly as its own filter shows them.
 *
 * The host's gender filter is not localized — it offers these six strings and
 * maps them to the enum on the wire — so the performer filter does the same:
 * the value is the display string, and the backend normalizes it.
 */
export const GENDER_VALUES = [
  "Female",
  "Male",
  "Transgender Male",
  "Transgender Female",
  "Intersex",
  "Non-Binary",
] as const;

/** Stash's display string -> the enum spelling the store stores. */
const GENDER_ENUM: Record<string, string> = {
  Female: "FEMALE",
  Male: "MALE",
  "Transgender Male": "TRANSGENDER_MALE",
  "Transgender Female": "TRANSGENDER_FEMALE",
  Intersex: "INTERSEX",
  "Non-Binary": "NON_BINARY",
};

const GENDER_DISPLAY = Object.fromEntries(
  Object.entries(GENDER_ENUM).map(([display, enumValue]) => [
    enumValue,
    display,
  ])
) as Record<string, string>;

/** The display string for an enum spelling (the saved preference's values). */
export function genderDisplay(enumValue: string): string {
  return GENDER_DISPLAY[enumValue] ?? enumValue;
}

/** The gender criterion's values for the quick buttons' bucket. */
export function genderValuesOf(
  gender: PerformerGender,
  trans: boolean
): string[] {
  return allowedGenders({ gender, trans, lib: true }).map(genderDisplay);
}

/** The bucket the quick buttons show for a gender criterion's value list. */
export function genderBucketOf(values: readonly string[]): {
  gender: PerformerGender;
  trans: boolean;
} {
  const enums = new Set(
    values.map((value) => GENDER_ENUM[value] ?? String(value).toUpperCase())
  );
  const female = enums.has("FEMALE") || enums.has("TRANSGENDER_FEMALE");
  const male = enums.has("MALE") || enums.has("TRANSGENDER_MALE");
  const trans = [
    "TRANSGENDER_FEMALE",
    "TRANSGENDER_MALE",
    "NON_BINARY",
    "INTERSEX",
  ].some((value) => enums.has(value));
  const gender: PerformerGender =
    female && male ? "both" : female ? "female" : male ? "male" : "both";
  return { gender, trans };
}

/** The host's word for a gender display string (Stash ships gender_types.*). */
export function genderValueLabel(value: string): string {
  const key = GENDER_ENUM[value];
  return key ? tn(`gender_types.${key}`) : value;
}

/**
 * The gender criterion. Its value stays the display string (the wire and the
 * backend normalize it), but the chip reads the host's gender words.
 */
export class GenderCriterion extends MultiStringCriterion {
  protected getLabelValue(_intl: CriterionIntl): string {
    return this.value.map(genderValueLabel).join(", ");
  }
}

/** Stash's gender criterion: a value list with include/exclude/null. */
export const GenderCriterionOption = new ModifierCriterionOption({
  messageID: "gender",
  type: "gender",
  modifierOptions: [
    CriterionModifier.Includes,
    CriterionModifier.Excludes,
    CriterionModifier.IsNull,
    CriterionModifier.NotNull,
  ],
  defaultModifier: CriterionModifier.Includes,
  options: [...GENDER_VALUES],
  makeCriterion: (option) =>
    new GenderCriterion(option as ModifierCriterionOption),
});

/**
 * The two scene-set filters, as multi-value criteria.
 *
 * They choose which scenes feed the performer aggregation, not an attribute
 * of the performer row: released/upcoming for the date window, and
 * normal/wanted/ignored for the reader's decision. A set of values is a
 * union; leaving one out is the point of the checkbox list.
 */
export const RELEASED_VALUES = ["released", "upcoming"] as const;
export const SCENE_STATE_VALUES = ["normal", "wanted", "ignored"] as const;
export const LIBRARY_VALUES = ["local", "remote"] as const;

export const ReleasedCriterionOption = new ModifierCriterionOption({
  messageID: "state.release",
  ownLabel: "state.release",
  type: "released",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...RELEASED_VALUES],
  optionLabels: {
    released: "released.released",
    upcoming: "released.upcoming",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

export const SceneStateCriterionOption = new ModifierCriterionOption({
  messageID: "state.sceneState",
  ownLabel: "state.sceneState",
  type: "scene_state",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...SCENE_STATE_VALUES],
  // The state button's own three words.
  optionLabels: {
    normal: "state.normal",
    wanted: "state.wanted",
    ignored: "state.ignored",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

/** The library switch as the same kind of set: local, remote, or both. */
export const PerformerLibraryCriterionOption = new ModifierCriterionOption({
  messageID: "dp.filter.library",
  ownLabel: "dp.filter.library",
  type: "library",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...LIBRARY_VALUES],
  optionLabels: {
    local: "dp.filter.owned",
    remote: "dp.filter.missing",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

/**
 * The state field as a criterion, with the same selection the injected filter
 * writes into native Stash: a presence question ((Any)/(None)) or values to
 * include and exclude, anded together. The chip and the card's rows are the
 * injected field's own wording and markup, so the two surfaces cannot teach
 * two different vocabularies.
 */
export class StatusCriterion extends Criterion {
  public selection: StateSelection = {
    modifier: "",
    included: [],
    excluded: [],
  };

  protected cloneValues(): void {
    this.selection = {
      modifier: this.selection.modifier,
      included: [...this.selection.included],
      excluded: [...this.selection.excluded],
    };
  }

  public isValid(): boolean {
    const selection = this.selection;
    return !!(
      selection.modifier ||
      selection.included.length ||
      selection.excluded.length
    );
  }

  public getLabel(_intl: CriterionIntl): string {
    return stateSelectionLabel(this.selection);
  }

  public toQueryParams(): Record<string, unknown> {
    return {
      type: this.criterionOption.type,
      modifier: this.selection.modifier,
      included: [...this.selection.included],
      excluded: [...this.selection.excluded],
    };
  }

  public fromDecodedParams(input: unknown): void {
    const decoded = (input ?? {}) as {
      modifier?: unknown;
      value?: unknown;
      included?: unknown;
      excluded?: unknown;
    };
    const values = (raw: unknown): string[] =>
      Array.isArray(raw)
        ? raw
            .map(String)
            .filter((value) =>
              STATE_VALUES.includes(value as (typeof STATE_VALUES)[number])
            )
        : [];
    const included = values(decoded.included);
    // The criterion used to be one option value; a link saved then still
    // names the state it filtered on.
    const legacy = decoded.value;
    if (!included.length && (legacy === "subscribed" || legacy === "ignored")) {
      included.push(legacy);
    }
    this.selection = {
      modifier:
        decoded.modifier === "any" || decoded.modifier === "none"
          ? decoded.modifier
          : "",
      included,
      excluded: values(decoded.excluded),
    };
  }

  public applyToCriterionInput(input: Record<string, unknown>): void {
    input[this.criterionOption.type] = {
      modifier: this.selection.modifier,
      value: [...this.selection.included],
      excluded: [...this.selection.excluded],
    };
  }
}

export const StatusCriterionOption = new CriterionOption({
  type: "status",
  messageID: "state.heading",
  ownLabel: "state.heading",
  makeCriterion: (option) => new StatusCriterion(option),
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
export const PerformerListFilterOptions = new ListFilterOptions("name", [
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

/** The model the performers page's state describes. */
export function performerFilterFromPage(input: {
  criteria: readonly string[];
  search: string;
  perPage: number;
  sort?: string;
}): ListFilterModel {
  const model = new ListFilterModel(PerformerListFilterOptions);
  model.configureCriteria(input.criteria);
  model.searchTerm = input.search;
  if (input.perPage > 0) model.itemsPerPage = input.perPage;
  if (input.sort) model.sortBy = input.sort;
  return model;
}

/** The dialog applied: the criteria, the search and the page size. */
export function splitPerformerFilter(model: ListFilterModel): {
  criteria: string[];
  search: string;
  perPage: number;
} {
  const criteria = model.criteria.filter((criterion) => criterion.isValid());
  return {
    criteria: criteria.map((criterion) =>
      JSON.stringify(criterion.toQueryParams())
    ),
    search: model.searchTerm,
    perPage: model.itemsPerPage,
  };
}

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
  model.configureCriteria(criteria);
  return model.criteria.length ? model.makeFilter() : undefined;
}

/** The model with its gender criterion set to the buttons' bucket. */
export function setGenderFilter(
  model: ListFilterModel,
  gender: PerformerGender,
  trans: boolean
): ListFilterModel {
  const next = model.clone();
  const rest = next.criteria.filter(
    (criterion) => criterion.criterionOption.type !== "gender"
  );
  if (gender === "both" && trans) {
    next.criteria = rest;
    return next;
  }
  const criterion = next.makeCriterion("gender") as MultiStringCriterion;
  criterion.value = genderValuesOf(gender, trans);
  next.criteria = [...rest, criterion];
  return next;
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
    includeUpcoming?: boolean;
    sceneState?: string;
  } = {}
): string[] {
  const defaults = defaultPerformerFilter(settings);
  let model = new ListFilterModel(PerformerListFilterOptions);
  model = setGenderFilter(model, defaults.gender, defaults.trans);
  // A list whose rows are all library records has nothing for the library
  // switch to answer; the "missing" default would empty it.
  if (!options.libraryLocked) {
    model = setLibraryFilter(model, defaults.lib);
  }
  // No release criterion means both ends of the window; released-only is
  // written in. The scene state is always a choice, so normal is selected
  // rather than implied by an empty criterion.
  if (options.includeUpcoming !== true) {
    model = setReleasedValues(model, ["released"]);
  }
  model = setSceneStateValues(model, [options.sceneState ?? "normal"]);
  return splitPerformerFilter(model).criteria;
}

/**
 * The criteria with the session-level released and scene-state choices
 * applied, keeping every other criterion. The session pickers drop the page
 * layer and re-read; the performers page reads criteria, so its model is
 * rewritten here at that same moment.
 */
export function sessionPerformerCriteria(
  criteria: readonly string[],
  includeUpcoming: boolean,
  sceneState: string
): string[] {
  let model = performerFilterFromPage({
    criteria,
    search: "",
    perPage: 40,
  });
  model = setReleasedValues(model, includeUpcoming ? [] : ["released"]);
  model = setSceneStateValues(model, [sceneState]);
  return splitPerformerFilter(model).criteria;
}

/** The values a multi-value criterion currently holds. */
export function multiValuesOf(model: ListFilterModel, type: string): string[] {
  const criterion = model.criteria.find(
    (entry) => entry.criterionOption.type === type
  ) as MultiStringCriterion | undefined;
  return criterion?.value ?? [];
}

/** The model with a multi-value criterion set, or removed when empty. */
export function setMultiValues(
  model: ListFilterModel,
  type: "released" | "scene_state" | "library",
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

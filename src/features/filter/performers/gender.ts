/**
 * The performer gender criterion: Stash's own option, with the host's words.
 *
 * Stash offers six display strings and maps them to an enum on the wire; this
 * store keeps the same spellings, and the backend normalizes them, so a value
 * stays the display string end to end. The list, the dialog editor and the
 * quick buttons' buckets all read the shared table in `data/gender`.
 *
 * The labels are Stash's own `gender_types.*` words, carried on the option as
 * `labelOf` — the generic multi-value criterion draws them for its chip and
 * both editors, so there is no gender criterion subclass.
 */
import { GENDER_KEYS, GENDER_VALUES, genderEnumOf } from "@/data/gender";
import { t } from "@/lib/i18n";
import {
  ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/models/list-filter/criteria/criterion";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { CriterionModifier } from "@/native/models/list-filter/types";
import {
  genderValuesOf,
  type PerformerGender,
} from "@/config/performer-filter";

export { GENDER_VALUES } from "@/data/gender";

/** The host's word for a gender display string (Stash ships gender_types.*). */
function genderValueLabel(value: string): string {
  const key = genderEnumOf(value);
  const labelKey = key ? GENDER_KEYS[key] : undefined;
  return labelKey ? t(labelKey) : value;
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
  // The gender words are Stash's own (`gender_types.*`), not plugin keys.
  labelOf: genderValueLabel,
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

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

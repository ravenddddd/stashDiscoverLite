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
import { GENDER_VALUES, genderDisplayOf, genderEnumOf } from "@/data/gender";
import { tn } from "@/lib/i18n";
import {
  ModifierCriterionOption,
  MultiStringCriterion,
} from "@/native/models/list-filter/criteria/criterion";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { CriterionModifier } from "@/native/models/list-filter/types";
import {
  allowedGenders,
  type PerformerGender,
} from "@/config/performer-filter";

export { GENDER_VALUES } from "@/data/gender";

/** The gender criterion's values for the quick buttons' bucket. */
export function genderValuesOf(
  gender: PerformerGender,
  trans: boolean
): string[] {
  return allowedGenders({ gender, trans, lib: true }).map(genderDisplayOf);
}

/** The bucket the quick buttons show for a gender criterion's value list. */
export function genderBucketOf(values: readonly string[]): {
  gender: PerformerGender;
  trans: boolean;
} {
  const enums = new Set(
    values.map((value) => genderEnumOf(value) ?? String(value).toUpperCase())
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
function genderValueLabel(value: string): string {
  const key = genderEnumOf(value);
  return key ? tn(`gender_types.${key}`) : value;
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

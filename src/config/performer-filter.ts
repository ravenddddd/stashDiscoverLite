/**
 * The performers filter's gender model.
 *
 * The saved answers are criteria values, one JSON setting
 * (`performerFilter`) read by `config/list-preferences`; this module owns the
 * domain: the filter's shape, the Stash gender spellings it keeps, the value
 * sets the criteria store, and the labels and cycle the quick buttons draw.
 *
 * The gender mapping is two axes. The bucket names the binary genders; the
 * trans switch adds the transgender pair, and — together with "both" — the
 * performers Stash files outside the binary. An empty or unrecognised gender
 * cannot be classified, so only "both" keeps it.
 */
import { genderDisplayOf, genderEnumOf } from "@/data/gender";
import { t } from "@/lib/i18n";

export type PerformerGender = "female" | "male" | "both";

export interface PerformerFilter {
  gender: PerformerGender;
  /** Include transgender, non-binary and intersex performers. */
  trans: boolean;
  /** Include performers the library already has. */
  lib: boolean;
}

/** The Stash gender spellings one filter keeps. */
export function allowedGenders(filter: PerformerFilter): string[] {
  const out: string[] = [];
  if (filter.gender === "female" || filter.gender === "both") {
    out.push("FEMALE");
  }
  if (filter.gender === "male" || filter.gender === "both") {
    out.push("MALE");
  }
  if (filter.trans) {
    if (filter.gender === "female" || filter.gender === "both") {
      out.push("TRANSGENDER_FEMALE");
    }
    if (filter.gender === "male" || filter.gender === "both") {
      out.push("TRANSGENDER_MALE");
    }
    // Non-binary and intersex ride with "both + trans": they belong to
    // neither binary bucket.
    if (filter.gender === "both") {
      out.push("NON_BINARY", "INTERSEX");
    }
  }
  return out;
}

/** The words the gender control uses, in the badge and in the dialog chip. */
export function genderLabel(gender: PerformerGender): string {
  if (gender === "both") return t("sdl.filter.performer.gender.both");
  return t("sdl.filter.performer.gender.only", {
    name: t(
      gender === "female"
        ? "sdl.filter.performer.gender.female"
        : "sdl.filter.performer.gender.male"
    ),
  });
}

/** The next bucket in the cycle: male → female → both → male. */
export function nextPerformerGender(current: PerformerGender): PerformerGender {
  if (current === "male") return "female";
  if (current === "female") return "both";
  return "male";
}

/** The library criterion's values: the library's own rows or the source's. */
export const PERFORMER_LIBRARY_VALUES = ["local", "remote"] as const;

/** The criterion's values for a bucket, every gender it keeps. */
export function genderValuesOf(
  gender: PerformerGender,
  trans: boolean
): string[] {
  return allowedGenders({ gender, trans, lib: true }).map(genderDisplayOf);
}

/** The criterion's values for a bucket; the neutral pair is no criterion. */
export function genderValuesFor(
  gender: PerformerGender,
  trans: boolean
): string[] {
  if (gender === "both" && trans) return [];
  return genderValuesOf(gender, trans);
}

/** The bucket a criterion's value list draws. */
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

/** The criterion's values for the library switch; both halves is no criterion. */
export function performerLibraryValuesFor(lib: boolean): string[] {
  return lib ? [] : ["remote"];
}

/** Whether the library switch's value list keeps the library's own rows. */
export function performerLibraryIncluded(values: readonly string[]): boolean {
  // No criterion is "both"; only a remote-only set excludes the library.
  return values.length === 0 || values.includes("local");
}

/** The saved values as the toolbar's three-button shape. */
export function performerFilterShape(
  genderValues: readonly string[],
  libraryValues: readonly string[]
): PerformerFilter {
  const bucket = genderValues.length
    ? genderBucketOf(genderValues)
    : { gender: "both" as const, trans: true };
  return {
    gender: bucket.gender,
    trans: bucket.trans,
    lib: performerLibraryIncluded(libraryValues),
  };
}

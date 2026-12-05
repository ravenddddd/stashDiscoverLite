/**
 * The performers filter's gender model.
 *
 * The saved answers (`perfGender`, `perfTrans`, `perfLib`) live in
 * `config/list-preferences`; this module owns the domain: the filter's
 * shape, the Stash gender spellings it keeps, and the labels and cycle the
 * quick buttons draw.
 *
 * The gender mapping is two axes. The bucket names the binary genders; the
 * trans switch adds the transgender pair, and — together with "both" — the
 * performers Stash files outside the binary. An empty or unrecognised gender
 * cannot be classified, so only "both" keeps it.
 */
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

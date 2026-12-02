/**
 * The performers view's saved filter defaults and the gender mapping.
 *
 * The settings carry the opening choices (`perfGender`, `perfTrans`,
 * `perfLib`); the page seeds them into the filter criteria once, and every
 * later change is a criterion on the address. There is no page-layer
 * parameter beside the criteria.
 *
 * The gender mapping is two axes. The bucket names the binary genders; the
 * trans switch adds the transgender pair, and — together with "both" — the
 * performers Stash files outside the binary. An empty or unrecognised gender
 * cannot be classified, so only "both" keeps it.
 */
import { settingBool, settingEnum } from "@/config/settings-registry";
import { t } from "@/lib/i18n";

export type PerformerGender = "female" | "male" | "both";

export interface PerformerFilter {
  gender: PerformerGender;
  /** Include transgender, non-binary and intersex performers. */
  trans: boolean;
  /** Include performers the library already has. */
  lib: boolean;
}

/** The default layer, however the settings were stored. */
export function defaultPerformerFilter(
  settings: Record<string, unknown> | null | undefined
): PerformerFilter {
  return {
    gender: settingEnum(settings, "perfGender") as PerformerGender,
    // Unset means "on": a filter that starts by keeping every gender.
    trans: settingBool(settings, "perfTrans"),
    lib: settingBool(settings, "perfLib"),
  };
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
  if (gender === "both") return t("dp.perfFilter.gender.both");
  return t("dp.perfFilter.gender.only", {
    name: t(
      gender === "female"
        ? "dp.perfFilter.gender.female"
        : "dp.perfFilter.gender.male"
    ),
  });
}

/** The next bucket in the cycle: male → female → both → male. */
export function nextPerformerGender(current: PerformerGender): PerformerGender {
  if (current === "male") return "female";
  if (current === "female") return "both";
  return "male";
}

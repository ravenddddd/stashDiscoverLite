/**
 * The performers view's discovery filters: the gender bucket, whether the
 * other genders ride along, and whether the library's own performers do.
 *
 * Two layers, highest first:
 *   page    — the address's `gender`, `trans` and `lib` parameters
 *   default — the `perfGender`, `perfTrans` and `perfLib` plugin settings
 *
 * Unlike the scene filters there is no session layer: these belong to the
 * page they were chosen on, or to the saved default.
 *
 * The gender mapping is two axes. The bucket names the binary genders; the
 * trans switch adds the transgender pair, and — together with "both" — the
 * performers Stash files outside the binary. An empty or unrecognised gender
 * cannot be classified, so only "both" keeps it.
 */
import { settingBool, settingEnum } from "@/config/settings-registry";
import { t } from "@/lib/i18n";
import { withParam } from "@/lib/url";

export type PerformerGender = "female" | "male" | "both";

export interface PerformerFilter {
  gender: PerformerGender;
  /** Include transgender, non-binary and intersex performers. */
  trans: boolean;
  /** Include performers the library already has. */
  lib: boolean;
}

/** The page layer: null means the setting answers. */
export interface PerformerFilterPage {
  gender: PerformerGender | null;
  trans: boolean | null;
  lib: boolean | null;
}

export const DEFAULT_PERFORMER_FILTER: PerformerFilter = {
  gender: "both",
  trans: true,
  lib: false,
};

const GENDERS: readonly PerformerGender[] = ["female", "male", "both"];
const KNOWN_GENDERS = new Set([
  "FEMALE",
  "MALE",
  "TRANSGENDER_FEMALE",
  "TRANSGENDER_MALE",
  "NON_BINARY",
  "INTERSEX",
]);

export function isPerformerGender(value: unknown): value is PerformerGender {
  return GENDERS.includes(value as PerformerGender);
}

function flagParam(value: string | null): boolean | null {
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return null;
}

/** The address's page layer, with nulls when it names nothing. */
export function performerFilterFromSearch(search: string): PerformerFilterPage {
  try {
    const params = new URLSearchParams(search || "");
    const raw = params.get("gender");
    const gender = isPerformerGender(raw) ? raw : null;
    return {
      gender,
      trans: flagParam(params.get("trans")),
      lib: flagParam(params.get("lib")),
    };
  } catch {
    // A malformed address names nothing; the setting answers.
    return { gender: null, trans: null, lib: null };
  }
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

/** The value a page uses: its own page layer, then the setting. */
export function effectivePerformerFilter(
  page: PerformerFilterPage,
  settings: Record<string, unknown> | null | undefined
): PerformerFilter {
  const fallback = defaultPerformerFilter(settings);
  return {
    gender: page.gender ?? fallback.gender,
    trans: page.trans ?? fallback.trans,
    lib: page.lib ?? fallback.lib,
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

/** Whether a card's gender survives the filter. */
export function genderMatches(
  gender: string | null | undefined,
  filter: PerformerFilter
): boolean {
  const value = String(gender ?? "")
    .trim()
    .toUpperCase();
  // An empty or unrecognised gender cannot be placed in the male or female
  // bucket; only the "both" view keeps it.
  if (!value || !KNOWN_GENDERS.has(value)) return filter.gender === "both";
  return allowedGenders(filter).includes(value);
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

/** `url` with the page layer written; nulls are dropped, so defaults answer. */
export function withPerformerFilterParams(
  url: string,
  page: PerformerFilterPage
): string {
  let next = withParam(url, "gender", page.gender);
  next = withParam(
    next,
    "trans",
    page.trans === null ? null : page.trans ? "1" : "0"
  );
  return withParam(
    next,
    "lib",
    page.lib === null ? null : page.lib ? "1" : "0"
  );
}

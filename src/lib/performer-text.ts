/**
 * The two performer labels both the tab and the modal render.
 *
 * Stash returns gender as an enum and birthdays as ISO dates; both need a
 * human-readable form, and both appear in more than one place.
 */
import { t } from "./i18n";

const GENDER_KEYS: Record<string, string> = {
  FEMALE: "performer.gender.female",
  MALE: "performer.gender.male",
  TRANSGENDER_MALE: "performer.gender.transMale",
  TRANSGENDER_FEMALE: "performer.gender.transFemale",
  INTERSEX: "performer.gender.intersex",
  NON_BINARY: "performer.gender.nonBinary",
};

/** "" for an unknown or missing value, so callers can skip the field. */
export function genderLabel(value: unknown): string {
  const key = GENDER_KEYS[String(value ?? "").toUpperCase()];
  return key ? t(key) : "";
}

/** Whole years since `birthDate`; "" when missing, unparseable or implausible. */
/** Age at a given date, for the card's "at production" line. */
export function ageAtDate(
  birthDate: string | null | undefined,
  atDate: string | null | undefined
): string {
  if (!birthDate || !atDate) return "";
  const born = new Date(birthDate);
  const at = new Date(atDate);
  if (Number.isNaN(born.getTime()) || Number.isNaN(at.getTime())) return "";
  let age = at.getFullYear() - born.getFullYear();
  const monthDelta = at.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && at.getDate() < born.getDate())) {
    age--;
  }
  return age >= 0 && age < 130 ? String(age) : "";
}

export function ageFromBirthDate(birthDate: string | null | undefined): string {
  if (!birthDate) return "";
  const born = new Date(birthDate);
  if (Number.isNaN(born.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const monthDelta = now.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < born.getDate())) {
    age--;
  }
  return age >= 0 && age < 130 ? String(age) : "";
}

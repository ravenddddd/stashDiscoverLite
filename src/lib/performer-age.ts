/**
 * Performer labels derived from Stash's data.
 *
 * Gender names now come from the copied `native.gender_types.*` entries, so
 * the only text left here is the age that the scene dialog shows next to a
 * performer card.
 */

/**
 * Whole years since `birthDate` at `atDate`; "" when a value is missing,
 * unparseable or implausible. No date means today, as Stash's `TextUtils.age`
 * does.
 */
export function ageAtDate(
  birthDate: string | null | undefined,
  atDate: string | null | undefined
): string {
  if (!birthDate) return "";
  const born = new Date(birthDate);
  const at = atDate ? new Date(atDate) : new Date();
  if (Number.isNaN(born.getTime()) || Number.isNaN(at.getTime())) return "";
  let age = at.getFullYear() - born.getFullYear();
  const monthDelta = at.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && at.getDate() < born.getDate())) {
    age--;
  }
  return age >= 0 && age < 130 ? String(age) : "";
}

/**
 * Stash's gender spellings, one table for every surface.
 *
 * Stash's filter offers six display strings and maps them to an enum on the
 * wire (its utils/gender.ts); this store keeps the same spellings. The words a
 * surface shows and the icons it draws stay with that surface — this is only
 * the mapping they share.
 */

/** Stash's display string -> the enum spelling the store stores. */
const GENDER_ENUM: Record<string, string> = {
  Female: "FEMALE",
  Male: "MALE",
  "Transgender Male": "TRANSGENDER_MALE",
  "Transgender Female": "TRANSGENDER_FEMALE",
  Intersex: "INTERSEX",
  "Non-Binary": "NON_BINARY",
};

/** The catalog key of Stash's word for each enum spelling. */
export const GENDER_KEYS: Record<string, string> = {
  FEMALE: "native.gender_types.FEMALE",
  MALE: "native.gender_types.MALE",
  TRANSGENDER_MALE: "native.gender_types.TRANSGENDER_MALE",
  TRANSGENDER_FEMALE: "native.gender_types.TRANSGENDER_FEMALE",
  INTERSEX: "native.gender_types.INTERSEX",
  NON_BINARY: "native.gender_types.NON_BINARY",
};

/** Stash's display strings, in the order its filter shows them. */
export const GENDER_VALUES = Object.keys(GENDER_ENUM);

/** Stash's enum spellings, in the same order. */
export const GENDER_ENUMS = Object.values(GENDER_ENUM);

const GENDER_DISPLAY = Object.fromEntries(
  Object.entries(GENDER_ENUM).map(([display, enumValue]) => [
    enumValue,
    display,
  ])
) as Record<string, string>;

/**
 * The enum spelling a display string or an enum spelling names, if either.
 *
 * A source's profile may carry the words ("Transgender Male") or the store's
 * spelling ("TRANSGENDER_MALE"); both are recognized.
 */
export function genderEnumOf(value: unknown): string | undefined {
  const text = String(value ?? "").trim();
  const display = GENDER_ENUM[text];
  if (display) return display;
  const upper = text.toUpperCase();
  return GENDER_ENUMS.includes(upper) ? upper : undefined;
}

/** The display string for an enum spelling. */
export function genderDisplayOf(enumValue: string): string {
  return GENDER_DISPLAY[enumValue] ?? enumValue;
}

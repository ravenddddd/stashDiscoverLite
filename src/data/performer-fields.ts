/**
 * Turning a stash-box performer into fields Stash will accept.
 *
 * The rules here are shaped by what has actually been rejected or lost:
 * `stash_ids` is replaced wholesale by `performerUpdate`, so it has to be
 * merged rather than overwritten; `height_cm` must be a finite number, not
 * `"160cm"`; and a fill-only update must not write a value the library already
 * has, nor clear a local-only field the box never sent.
 */
import { emptyVal, enumToDisplay } from "../lib/format";
import type {
  BodyModification,
  BoxPerformerProfile,
  LocalPerformerRecord,
  PerformerDetailInput,
  StashIdLink,
} from "./performer-types";

/** A finite number, or `undefined` for empty and non-numeric values. */
export function numOrUndefined(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number =
    typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(number) ? number : undefined;
}

/** `[{location, description}]` → Stash's free-text `location: description; …`. */
export function modsToString(
  list: readonly BodyModification[] | null | undefined
): string {
  return (list ?? [])
    .map((entry) =>
      entry.description
        ? `${entry.location}: ${entry.description}`
        : entry.location
    )
    .join("; ");
}

/**
 * Replace this source's id, keep every other source's entry.
 *
 * Stash's `performerUpdate` treats `stash_ids` as a whole-list replacement, so
 * passing only the new link would delete the performer's ids from every other
 * box.
 */
export function mergeStashIds(
  existing: readonly StashIdLink[] | null | undefined,
  endpoint: string,
  newId: string | number
): StashIdLink[] {
  const ep = String(endpoint ?? "").toLowerCase();
  const out: StashIdLink[] = [];
  let replaced = false;

  for (const link of existing ?? []) {
    if (!link?.endpoint) continue;
    if (String(link.endpoint).toLowerCase() === ep) {
      out.push({ endpoint: link.endpoint, stash_id: newId });
      replaced = true;
    } else {
      out.push({ endpoint: link.endpoint, stash_id: link.stash_id });
    }
  }

  if (!replaced) out.push({ endpoint, stash_id: newId });
  return out;
}

/** `B80` + waist + hip, hyphenated; empty parts are skipped. */
export function boxMeasurements(performer: BoxPerformerProfile): string {
  const parts: string[] = [];
  const bust = `${performer.band_size ?? ""}${performer.cup_size ?? ""}`;
  if (bust) parts.push(bust);
  if (!emptyVal(performer.waist_size)) parts.push(String(performer.waist_size));
  if (!emptyVal(performer.hip_size)) parts.push(String(performer.hip_size));
  return parts.join("-");
}

/** `2010 - 2019`, or whichever end the box has. */
export function boxCareer(performer: BoxPerformerProfile): string {
  const start = performer.career_start_year;
  const end = performer.career_end_year;
  if (!emptyVal(start) && !emptyVal(end)) return `${start} - ${end}`;
  if (!emptyVal(start) || !emptyVal(end)) return String(start ?? end);
  return "";
}

/** URL strings from either form the box API uses. */
export function boxUrls(performer: BoxPerformerProfile): string[] {
  const out: string[] = [];
  for (const entry of performer.urls ?? []) {
    const url = typeof entry === "string" ? entry : (entry?.url ?? "");
    if (url) out.push(url);
  }
  return out;
}

/**
 * The fields a box may write, given how much it is allowed to overwrite.
 *
 * `overwrite = false` fills blanks only; identical values are never written,
 * so a fill-only run cannot touch a row it would not change. `overwrite = true`
 * lets any non-empty box value replace the local one — but a field the box did
 * not send is simply absent from the input, never cleared.
 */
export function buildPerfDetailInput(
  localPerformer: LocalPerformerRecord | null | undefined,
  performer: BoxPerformerProfile,
  overwrite: boolean
): PerformerDetailInput {
  const local = localPerformer ?? { id: "" };
  const out: PerformerDetailInput = {};

  const need = (localValue: unknown, boxValue: unknown): boolean =>
    !emptyVal(boxValue) &&
    (overwrite || emptyVal(localValue)) &&
    boxValue !== localValue;

  if (need(local.gender, performer.gender)) {
    out.gender = performer.gender as string;
  }
  if (need(local.birthdate, performer.birth_date)) {
    out.birthdate = performer.birth_date as string;
  }
  if (need(local.death_date, performer.death_date)) {
    out.death_date = performer.death_date as string;
  }
  if (need(local.country, performer.country)) {
    out.country = performer.country as string;
  }

  const ethnicity = emptyVal(performer.ethnicity)
    ? undefined
    : enumToDisplay(performer.ethnicity);
  if (need(local.ethnicity, ethnicity)) out.ethnicity = ethnicity as string;

  const hairColor = emptyVal(performer.hair_color)
    ? undefined
    : enumToDisplay(performer.hair_color);
  if (need(local.hair_color, hairColor)) out.hair_color = hairColor as string;

  const eyeColor = emptyVal(performer.eye_color)
    ? undefined
    : enumToDisplay(performer.eye_color);
  if (need(local.eye_color, eyeColor)) out.eye_color = eyeColor as string;

  const height = numOrUndefined(performer.height);
  if (height !== undefined && need(local.height_cm, height)) {
    out.height_cm = height;
  }

  const measurements = boxMeasurements(performer);
  if (
    measurements &&
    (overwrite || emptyVal(local.measurements)) &&
    measurements !== local.measurements
  ) {
    out.measurements = measurements;
  }

  const career = boxCareer(performer);
  if (
    career &&
    (overwrite || emptyVal(local.career_length)) &&
    career !== local.career_length
  ) {
    out.career_length = career;
  }

  if (performer.tattoos?.length) {
    const text = modsToString(performer.tattoos);
    if ((overwrite || emptyVal(local.tattoos)) && text !== local.tattoos) {
      out.tattoos = text;
    }
  }

  if (performer.piercings?.length) {
    const text = modsToString(performer.piercings);
    if ((overwrite || emptyVal(local.piercings)) && text !== local.piercings) {
      out.piercings = text;
    }
  }

  return out;
}

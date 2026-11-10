/**
 * The create input for a quick import, built from a source's profile.
 *
 * The rule is "what the source actually said, in Stash's own vocabulary": the
 * name and the stash-id link always, the image when it is a fetchable URL,
 * and the descriptive fields each kind's input takes. Anything that would need
 * translating (a gender word, an age) is either mapped against Stash's enum or
 * left out — a create that Stash rejects leaves the reader with nothing, which
 * is worse than an import with fewer fields.
 */
import type { CreateKind } from "@/api/entity-create";

/** Stash's gender enum spellings; a box word outside them is not sent. */
const GENDERS = new Set([
  "FEMALE",
  "MALE",
  "TRANSGENDER_MALE",
  "TRANSGENDER_FEMALE",
  "INTERSEX",
  "NON_BINARY",
]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface ProfileLike {
  name?: string;
  image?: string;
  aliases?: string[];
  /** Performer */
  gender?: string | null;
  birthDate?: string | null;
  country?: string | null;
  ethnicity?: string | null;
  hairColor?: string | null;
  eyeColor?: string | null;
  heightCm?: number | null;
  measurements?: string | null;
  fakeTits?: string | null;
  careerStart?: string | null;
  careerEnd?: string | null;
  tattoos?: string | null;
  piercings?: string | null;
  /** Studio */
  details?: string | null;
  urls?: string[];
  /** Tag */
  description?: string | null;
}

/** Only an http(s) URL: Stash takes a URL or a data URL, nothing else. */
function imageUrl(value: string | undefined): string | undefined {
  const text = (value ?? "").trim();
  return /^https?:\/\//i.test(text) ? text : undefined;
}

function text(value: string | null | undefined): string | undefined {
  const trimmed = (value ?? "").trim();
  return trimmed || undefined;
}

function list(values: string[] | undefined): string[] | undefined {
  const kept = (values ?? []).map((one) => one.trim()).filter(Boolean);
  return kept.length ? kept : undefined;
}

/** Drops the keys with nothing to say; Stash's inputs treat absent as unset. */
function compact(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value) && !value.length) continue;
    out[key] = value;
  }
  return out;
}

export function importInput(
  kind: CreateKind,
  profile: ProfileLike,
  endpoint: string,
  stashId: string
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    name: text(profile.name) ?? "",
    image: imageUrl(profile.image),
    stash_ids: [{ endpoint, stash_id: stashId }],
  };

  if (kind === "performer") {
    const gender = (profile.gender ?? "").trim().toUpperCase();
    const birthdate = (profile.birthDate ?? "").trim();
    return compact({
      ...base,
      gender: GENDERS.has(gender) ? gender : undefined,
      birthdate: ISO_DATE.test(birthdate) ? birthdate : undefined,
      country: text(profile.country),
      ethnicity: text(profile.ethnicity),
      hair_color: text(profile.hairColor),
      eye_color: text(profile.eyeColor),
      height_cm:
        typeof profile.heightCm === "number" && profile.heightCm > 0
          ? Math.round(profile.heightCm)
          : undefined,
      measurements: text(profile.measurements),
      fake_tits: text(profile.fakeTits),
      career_start: text(profile.careerStart),
      career_end: text(profile.careerEnd),
      tattoos: text(profile.tattoos),
      piercings: text(profile.piercings),
      alias_list: list(profile.aliases),
    });
  }

  if (kind === "studio") {
    return compact({
      ...base,
      aliases: list(profile.aliases),
      details: text(profile.details),
      urls: list(profile.urls),
    });
  }

  return compact({
    ...base,
    aliases: list(profile.aliases),
    description: text(profile.description),
  });
}

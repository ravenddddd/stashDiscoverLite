/**
 * The source's own record of a performer, a studio or a tag.
 *
 * The page opens one when the entity is not in the library: a recent answer
 * comes from the store, an older one asks the source once and stores the
 * answer. A source that could not be read rejects — a page must not treat an
 * outage as a missing entity.
 */
import { storeOp } from "./plugin-op";

/**
 * The performer's page fields, as the source answered them.
 *
 * `catalog.performer` keeps the card fields; this is the full profile the
 * page draws.
 */
interface BoxPerformerProfile {
  id: string;
  name?: string;
  image?: string;
  gender?: string;
  birth_date?: string;
  country?: string;
  aliases?: string[];
  ethnicity?: string;
  hair_color?: string;
  eye_color?: string;
  height?: number;
  band_size?: number;
  cup_size?: string;
  waist_size?: number;
  hip_size?: number;
  breast_type?: string;
  tattoos?: Array<{ location?: string; description?: string }>;
  piercings?: Array<{ location?: string; description?: string }>;
  career_start_year?: number;
  career_end_year?: number;
  disambiguation?: string;
}

/**
 * A profile the source answered, or null when it has no such record.
 *
 * A source that could not be read rejects instead: a page must not treat an
 * outage as a missing entity and send the reader away.
 */
function profileAnswer<T>(
  profile: T | null | undefined,
  error: string | undefined
): T | null {
  if (!profile && error) throw new Error(error);
  return profile ?? null;
}

/**
 * The extended profile for a performer who is not in the library.
 *
 * The server answers from its cache when it has a recent copy; otherwise it
 * asks the source once and stores the answer.
 */
export async function boxPerformerProfile(
  endpoint: string,
  performerId: string,
  force = false
): Promise<BoxPerformerProfile | null> {
  const result = await storeOp<{
    performer: BoxPerformerProfile | null;
    error?: string;
  }>("box.profile", { endpoint, performer_id: performerId, force });
  return profileAnswer(result?.performer, result?.error);
}

/** A studio's page fields, as the source answered them. */
interface BoxStudioProfile {
  id: string;
  name?: string;
  image?: string;
  aliases?: string[];
  urls?: string[];
  parent?: { id?: string; name?: string } | null;
}

/** A tag's page fields, as the source answered them. */
interface BoxTagProfile {
  id: string;
  name?: string;
  description?: string;
  aliases?: string[];
  category?: { id?: string; name?: string } | null;
}

/**
 * The extended profile for a tag that is not in the library.
 *
 * Same shape as the other two: a recent answer comes from the store, an old
 * one asks the source once.
 */
export async function boxTagProfile(
  endpoint: string,
  tagId: string,
  force = false
): Promise<BoxTagProfile | null> {
  const result = await storeOp<{
    tag: BoxTagProfile | null;
    error?: string;
  }>("box.tag", { endpoint, tag_id: tagId, force });
  return profileAnswer(result?.tag, result?.error);
}

/**
 * The extended profile for a studio who is not in the library.
 *
 * Same shape as the performer's: the server answers from its cache when it has
 * a recent copy, otherwise it asks the source once and stores the answer.
 */
export async function boxStudioProfile(
  endpoint: string,
  studioId: string,
  force = false
): Promise<BoxStudioProfile | null> {
  const result = await storeOp<{
    studio: BoxStudioProfile | null;
    error?: string;
  }>("box.studio", { endpoint, studio_id: studioId, force });
  return profileAnswer(result?.studio, result?.error);
}

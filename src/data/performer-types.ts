/**
 * Shapes shared by the performer planner and the performer detail form.
 *
 * These mirror what Stash and a stash-box return, not what this plugin would
 * design: `stash_ids` may arrive in any case, box fields may be enums, numbers
 * or strings like `160cm`, and a local performer only has the fields the query
 * asked for.
 */

/** One entry of a performer's `stash_ids`. */
export interface StashIdLink {
  endpoint?: string | null;
  stash_id?: string | number | null;
}

/** A row from Stash's `findPerformers`, as this plugin uses it. */
export interface RawLocalPerformer {
  id?: string | null;
  name?: string | null;
  image_path?: string | null;
  alias_list?: Array<string | null> | null;
  stash_ids?: StashIdLink[] | null;
}

/** A local performer after the raw row has been reduced to what matters. */
export interface LocalPerformerRecord {
  id: string;
  name?: string | null;
  image_path?: string | null;
  stash_ids?: StashIdLink[];
  aliases?: string[];
  // Detail fields are compared, never computed; their exact type does not
  // matter, only whether they are empty.
  gender?: unknown;
  birthdate?: unknown;
  death_date?: unknown;
  country?: unknown;
  ethnicity?: unknown;
  hair_color?: unknown;
  eye_color?: unknown;
  height_cm?: unknown;
  measurements?: unknown;
  career_length?: unknown;
  tattoos?: unknown;
  piercings?: unknown;
}

/** A body modification as stash-box returns it. */
export interface BodyModification {
  location: string;
  description?: string | null;
}

/** The subset of a stash-box performer the planner and the detail form read. */
export interface BoxPerformerProfile {
  id?: string | number | null;
  name?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  death_date?: string | null;
  country?: string | null;
  ethnicity?: string | null;
  hair_color?: string | null;
  eye_color?: string | null;
  height?: string | number | null;
  band_size?: string | number | null;
  cup_size?: string | null;
  waist_size?: string | number | null;
  hip_size?: string | number | null;
  career_start_year?: string | number | null;
  career_end_year?: string | number | null;
  tattoos?: BodyModification[] | null;
  piercings?: BodyModification[] | null;
  aliases?: Array<string | null> | null;
  urls?: Array<string | { url?: string | null }> | null;
}

/** What the planner needs from a box performer. */
export interface BoxPerformerCandidate {
  id?: string | number | null;
  name?: string | null;
  aliases?: Array<string | null> | null;
}

/** The fields a box may fill in on an existing local performer. */
export interface PerformerDetailInput {
  gender?: string;
  birthdate?: string;
  death_date?: string;
  country?: string;
  ethnicity?: string;
  hair_color?: string;
  eye_color?: string;
  height_cm?: number;
  measurements?: string;
  career_length?: string;
  tattoos?: string;
  piercings?: string;
}

/** Three lookup tables built from one `findPerformers(per_page:-1)` call. */
export interface PerformerIndex {
  byStashId: Record<string, LocalPerformerRecord>;
  byName: Record<string, LocalPerformerRecord[]>;
  byAlias: Record<string, LocalPerformerRecord[]>;
  at: number;
}

/**
 * How a box performer was matched.
 *
 * `ambiguous` means several local performers share the name and none can be
 * ruled out by a same-source id; the caller must not guess.
 */
export type PerformerMatch = "id" | "name" | "alias" | "ambiguous" | "new";

export interface PerformerPlan {
  boxId: string;
  name: string;
  how: PerformerMatch;
  rec: LocalPerformerRecord | null;
}

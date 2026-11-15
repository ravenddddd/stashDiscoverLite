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

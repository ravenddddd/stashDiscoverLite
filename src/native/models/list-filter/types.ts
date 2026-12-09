/**
 * Copied from Stash, ui/v2.5/src/models/list-filter/types.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: `CriterionModifier` is a local const object rather than Stash's
 * generated GraphQL enum (the values are the same strings, so the encoded
 * filter reads the same), the value types the catalog cannot answer are gone,
 * and `CriterionType` names this plugin's criteria instead of Stash's. Two
 * plugin additions: `ILabeledId.inLibrary` (so a picker row can show the
 * library cloud) and `IGenderFilterValue` (the performer filter's pair).
 */

/**
 * The comparison a criterion makes. The member names and wire values are
 * Stash's own, which keeps an encoded filter readable next to a native URL.
 */
export const CriterionModifier = {
  Equals: "EQUALS",
  NotEquals: "NOT_EQUALS",
  GreaterThan: "GREATER_THAN",
  LessThan: "LESS_THAN",
  IsNull: "IS_NULL",
  NotNull: "NOT_NULL",
  Includes: "INCLUDES",
  IncludesAll: "INCLUDES_ALL",
  Excludes: "EXCLUDES",
  MatchesRegex: "MATCHES_REGEX",
  NotMatchesRegex: "NOT_MATCHES_REGEX",
  Between: "BETWEEN",
  NotBetween: "NOT_BETWEEN",
} as const;

export type CriterionModifier =
  (typeof CriterionModifier)[keyof typeof CriterionModifier];

/**
 * The criteria the catalog can answer.
 *
 * Every name is one the scene row (or a table joined to it) actually holds:
 * a text column, a date column, the duration, the performer/studio/tag links,
 * the tag count, and the ownership mirror. Stash offers about fifty more, and
 * they read fields this store never sees — showing them would promise a
 * filter the backend cannot honour.
 */
export type CriterionType =
  | "title"
  | "code"
  | "details"
  | "director"
  | "url"
  | "date"
  | "production_date"
  | "duration"
  | "performers"
  | "studios"
  | "tags"
  | "tag_count"
  | "library"
  // The performer list's own criteria.
  | "name"
  | "aliases"
  | "country"
  | "birthdate"
  | "birth_year"
  | "age"
  | "scene_count"
  | "stash_id"
  | "filter_favorites"
  | "status"
  | "gender"
  // The source profile's page-only fields (the crawl stores them with scenes).
  | "disambiguation"
  | "ethnicity"
  | "hair_color"
  | "eye_color"
  | "measurements"
  | "fake_tits"
  | "tattoos"
  | "piercings"
  | "height_cm"
  | "career_start"
  | "career_end"
  | "death_date"
  | "death_year"
  // The scene-set filters, carried as criteria on the performers page.
  | "released"
  | "scene_state"
  // The Discover scenes lists' data scope: the stored rows only.
  | "cache";

/** The performer filter's gender bucket and its "other genders" switch. */
export interface IGenderFilterValue {
  gender: "female" | "male" | "both";
  trans: boolean;
}

/** One entity in a picker: the box id and the name the row shows. */
export interface ILabeledId {
  id: string;
  label: string;
  /** False when the entity exists only on the source; draws a cloud. */
  inLibrary?: boolean;
}

/** A multi-valued criterion: the included ids and the excluded ones. */
export interface ILabeledValueListValue {
  items: ILabeledId[];
  excluded: ILabeledId[];
}

/** A number or date criterion's one or two values. */
export interface IRangeValue<V> {
  value: V | undefined;
  value2: V | undefined;
}

export type INumberValue = IRangeValue<number>;
export type IDateValue = IRangeValue<string>;

/**
 * Copied from Stash, ui/v2.5/src/models/list-filter/scenes.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: only the criteria the catalog can answer are listed. Stash's
 * scene list offers about fifty, and they read the local library's files,
 * markers, ratings and play history — fields this store never sees. The
 * names, order and message ids of the ones kept are Stash's own, so the
 * dialog reads like the native one.
 */
import {
  createDateCriterionOption,
  createDurationCriterionOption,
  createNumberCriterionOption,
  createStringCriterionOption,
  ModifierCriterionOption,
  MultiStringCriterion,
  ObjectsCriterionOption,
  OptionCriterionOption,
} from "./criterion";
import { ListFilterOptions } from "./filter-options";
import { CriterionModifier } from "./types";

const defaultSortBy = "date";

/**
 * The release window as a set. Both values are one criterion: leaving one
 * out is the whole point of the checkbox list.
 */
export const RELEASED_VALUES = ["released", "upcoming"] as const;
/** The reader's scene state as a set: normal, wanted or ignored. */
export const SCENE_STATE_VALUES = ["normal", "wanted", "ignored"] as const;
/** The data scope: the stored rows only. Absent means the source may fill. */
export const CACHE_VALUES = ["cached"] as const;

/**
 * The release window and the scene state are criteria on every list, not
 * requests flags beside them, so the quick buttons, the dialog and the
 * sidebar all edit the one thing the request carries.
 */
export const ReleasedCriterionOption = new ModifierCriterionOption({
  messageID: "state.release",
  ownLabel: "state.release",
  type: "released",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...RELEASED_VALUES],
  optionLabels: {
    released: "released.released",
    upcoming: "released.upcoming",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

export const CacheCriterionOption = new ModifierCriterionOption({
  messageID: "dp.filter.cache",
  ownLabel: "dp.filter.cache",
  type: "cache",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...CACHE_VALUES],
  optionLabels: { cached: "dp.cache.on" },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

export const SceneStateCriterionOption = new ModifierCriterionOption({
  messageID: "state.sceneState",
  ownLabel: "state.sceneState",
  type: "scene_state",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...SCENE_STATE_VALUES],
  // The state button's own three words.
  optionLabels: {
    normal: "state.normal",
    wanted: "state.wanted",
    ignored: "state.ignored",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

export const PerformersCriterionOption = new ObjectsCriterionOption(
  "performers",
  "performers",
  "performers",
  true
);

export const StudiosCriterionOption = new ObjectsCriterionOption(
  "studios",
  "studios",
  "studios",
  false
);

export const TagsCriterionOption = new ObjectsCriterionOption(
  "tags",
  "tags",
  "tags",
  true
);

/** Whether the library already holds the scene. Stash has no such criterion. */
export const LibraryCriterionOption = new OptionCriterionOption({
  messageID: "organized",
  type: "library",
  values: ["missing", "owned"],
  ownLabel: "dp.filter.library",
  optionLabels: {
    missing: "dp.filter.missing",
    owned: "dp.filter.owned",
  },
});

const criterionOptions = [
  createStringCriterionOption("title"),
  createStringCriterionOption("code", "scene_code"),
  createStringCriterionOption("details"),
  createStringCriterionOption("director"),
  createStringCriterionOption("url"),
  createDateCriterionOption("date"),
  createDateCriterionOption("production_date"),
  createDurationCriterionOption("duration"),
  PerformersCriterionOption,
  StudiosCriterionOption,
  TagsCriterionOption,
  createNumberCriterionOption("tag_count"),
  LibraryCriterionOption,
];

export const SceneListFilterOptions = new ListFilterOptions(
  defaultSortBy,
  criterionOptions
);

/**
 * The Discover scenes lists' own set: the catalog's criteria plus the
 * release window and the scene state, which are criteria there because the
 * quick buttons, the dialog and the sidebar all edit them. The injected
 * entity tab keeps the smaller set: its window and state ride its own
 * session layer, and a criterion it cannot answer would be a trap.
 */
export const FilmListFilterOptions = new ListFilterOptions(defaultSortBy, [
  ...criterionOptions,
  ReleasedCriterionOption,
  SceneStateCriterionOption,
  CacheCriterionOption,
]);

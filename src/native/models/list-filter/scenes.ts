/**
 * Copied from Stash, ui/v2.5/src/models/list-filter/scenes.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: only the criteria the catalog can answer are listed. Stash's
 * scene list offers about fifty, and they read the local library's files,
 * markers, ratings and play history — fields this store never sees. The
 * names and message ids of the ones kept are Stash's own; the order is the
 * plugin's (url, date and production date lead). Four criteria are new:
 * Released, SceneState, Cache and Library, with `FilmListFilterOptions`
 * carrying the two the plugin's own model adds.
 */
import {
  createDateCriterionOption,
  createDurationCriterionOption,
  createNumberCriterionOption,
  createStringCriterionOption,
  ModifierCriterionOption,
  MultiStringCriterion,
  ObjectsCriterionOption,
} from "./criteria/criterion";
import { ListFilterOptions } from "./filter-options";
import { CriterionModifier } from "./types";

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
  messageID: "sdl.filter.scene.release",
  ownLabel: "sdl.filter.scene.release",
  type: "released",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...RELEASED_VALUES],
  optionLabels: {
    released: "sdl.filter.scene.release.released",
    upcoming: "sdl.filter.scene.release.upcoming",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

// The stored-rows scope: the model carries it (a search, a stored sort or a
// decision view implies it), but it is not a reader's control — the lists
// that read the store say so themselves, and every other list asks a source.
export const CacheCriterionOption = new ModifierCriterionOption({
  messageID: "sdl.filter.scene.cache",
  ownLabel: "sdl.filter.scene.cache",
  type: "cache",
  hidden: true,
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...CACHE_VALUES],
  optionLabels: { cached: "sdl.filter.scene.cache.cached" },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
});

export const SceneStateCriterionOption = new ModifierCriterionOption({
  messageID: "sdl.filter.scene.state",
  ownLabel: "sdl.filter.scene.state",
  type: "scene_state",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...SCENE_STATE_VALUES],
  // The state button's own three words.
  optionLabels: {
    normal: "sdl.filter.scene.state.normal",
    wanted: "sdl.filter.scene.state.wanted",
    ignored: "sdl.filter.scene.state.ignored",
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

/**
 * Whether the library already holds the scene. A set like the release window:
 * empty (neither picked) is both, one picked is that half only. Stash has no
 * such criterion.
 */
export const LIBRARY_VALUES = ["missing", "owned"] as const;

export const LibraryCriterionOption = new ModifierCriterionOption({
  messageID: "sdl.filter.library",
  ownLabel: "sdl.filter.library",
  type: "library",
  modifierOptions: [CriterionModifier.Includes],
  defaultModifier: CriterionModifier.Includes,
  options: [...LIBRARY_VALUES],
  optionLabels: {
    missing: "sdl.filter.library.missing",
    owned: "sdl.filter.library.owned",
  },
  makeCriterion: (option) =>
    new MultiStringCriterion(option as ModifierCriterionOption),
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

export const SceneListFilterOptions = new ListFilterOptions(criterionOptions);

/**
 * Every scene-filter surface's set: the catalog's criteria plus the release
 * window, the scene state and the cache scope, which are criteria because the
 * quick buttons, the dialog and the sidebar all edit them. The smaller
 * `SceneListFilterOptions` stays the model's own default; no surface builds
 * its filter with it, because a list that cannot answer those three would
 * offer controls that do nothing.
 */
export const FilmListFilterOptions = new ListFilterOptions([
  ...criterionOptions,
  ReleasedCriterionOption,
  SceneStateCriterionOption,
  CacheCriterionOption,
]);

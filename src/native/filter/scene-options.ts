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
  ObjectsCriterionOption,
  OptionCriterionOption,
} from "./criterion";
import { ListFilterOptions } from "./filter-options";

const defaultSortBy = "date";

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

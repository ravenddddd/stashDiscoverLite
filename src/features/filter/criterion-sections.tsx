/**
 * The sections for specific criteria.
 *
 * Each one names its criterion type, the glyph its values draw and, where it
 * has one, its title; the generic row mechanism stays in `sections`. Released,
 * scene state and library are the plugin's own criteria, so there is no native
 * component to port. Status is a native multi-value option criterion: its
 * dialog editor is Stash's own checkbox list and its section is the generic
 * one below.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/native/stash";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import {
  faBox,
  faCalendarCheck,
  faCalendarXmark,
  faCloud,
} from "@/native/stash";
import { STATE_LOOK } from "@/ui/filters/state-filter-button";
import { MultiOptionSection } from "./sections";
import { stateValueIcon } from "./state/tags";

/** The release window: released, upcoming, or both. */
export function ReleasedSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection
      type="released"
      leading={(value) =>
        value === "released" ? faCalendarCheck : faCalendarXmark
      }
      {...props}
    />
  );
}

/** The scene state: normal, wanted, ignored. */
export function SceneStateSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection
      type="scene_state"
      leading={(value) => STATE_LOOK[value as keyof typeof STATE_LOOK]?.icon}
      {...props}
    />
  );
}

/** The library half: owned, missing, or both when neither is picked. */
export function LibrarySection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection
      type="library"
      leading={(value) => (value === "owned" ? faBox : faCloud)}
      {...props}
    />
  );
}

/**
 * The state field's section: the two values, selected or not.
 *
 * The generic mechanism draws it; the criterion behind it is the native
 * multi-value one the dialog edits, and an empty set is no filter.
 */
export function StatusSection(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
}): unknown {
  return (
    <MultiOptionSection type="status" leading={stateValueIcon} {...props} />
  );
}

/**
 * The performers view's filter kit.
 *
 * The dialog, chips, sidebar shell and criterion editors are the scenes
 * page's (`@/native/filter` and `../kit`); this module composes the
 * performer sidebar's sections. The gender criterion is Stash's own option
 * list, so the section is the native `SidebarListFilter`: pick values to
 * include, with (any)/(none) for the null modifiers.
 */
import {
  type CriterionOption,
  type ModifierCriterionOption,
} from "@/native/models/list-filter/criteria/criterion";
import { SidebarBooleanFilter } from "@/native/components/List/Filters/BooleanFilter";
import { SidebarAgeFilter } from "@/native/components/List/Filters/SidebarAgeFilter";
import { SidebarOptionFilter } from "@/native/components/List/Filters/OptionFilter";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/native/stash";
import { type FilterKit, useFilterKit } from "../kit";
import { PerformerListFilterOptions } from "./model";
import {
  ReleasedSection,
  SceneStateSection,
  StatusSection,
} from "../criterion-sections";

function optionOf(type: string): CriterionOption {
  const option = PerformerListFilterOptions.criterionOptions.find(
    (candidate) => candidate.type === type
  );
  if (!option) throw new Error(`performers filter has no ${type} criterion`);
  return option;
}

/** No criterion here carries an entity picker; the dialog never asks. */
const noEntityResults = () => () => ({
  results: [],
  loading: false,
});

/** The criteria this plugin adds to Stash's own, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["status", "released", "scene_state"]);

export function usePerformerFilter(props: {
  filter: ListFilterModel;
  total: number;
  onApply(next: ListFilterModel): void;
  /** The list's rows are all library records; the library switch is moot. */
  libraryLocked?: boolean;
}): FilterKit {
  return useFilterKit({
    filter: props.filter,
    total: props.total,
    apply: props.onApply,
    entityResults: noEntityResults,
    hiddenTypes: props.libraryLocked ? ["library"] : undefined,
    pluginCriteria: PLUGIN_CRITERIA,
    sections: (filter, setFilter) => (
      <>
        <ReleasedSection filter={filter} setFilter={setFilter} />
        <StatusSection filter={filter} setFilter={setFilter} />
        <SceneStateSection filter={filter} setFilter={setFilter} />
        <SidebarBooleanFilter
          option={optionOf("filter_favorites")}
          filter={filter}
          setFilter={setFilter}
          sectionID="favourite"
        />
        <SidebarOptionFilter
          option={optionOf("gender") as ModifierCriterionOption}
          filter={filter}
          setFilter={setFilter}
          sectionID="gender"
        />
        <SidebarAgeFilter
          option={optionOf("age")}
          filter={filter}
          setFilter={setFilter}
        />
      </>
    ),
  });
}

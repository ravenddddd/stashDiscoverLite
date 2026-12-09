/**
 * The one place a scene list's filter is assembled.
 *
 * Every surface keeps its own page layer (search, sort, page, released), and
 * hands this hook the criteria model plus the endpoint its rows come from.
 * What comes back is everything the ported native stack needs: the toolbar's
 * filter button, the chips row, the dialog, and the sidebar's content and
 * visibility. The chrome itself lives in `../kit`, and the sections in
 * `../sections` and the native ports.
 *
 * The model is the ported `ListFilterModel`, so a criterion has one
 * representation on screen and in the request (`makeFilter()`), whether it was
 * chosen in the dialog or in a sidebar section. Stash's own scene sidebar also
 * carries rating, folder, markers, organized, duplicate and performer age;
 * those read the local library's files and history, which this store does not
 * hold, so they are absent rather than pretending.
 */
import { entityResults, EntitySection } from "../sections";
import type { SceneFilterHost } from "../host";
import { type FilterKit, useFilterKit } from "../kit";
import {
  LibrarySection,
  ReleasedSection,
  SceneStateSection,
} from "../criterion-sections";
import type { CriterionOption } from "@/native/models/list-filter/criteria/criterion";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { SidebarDurationFilter } from "@/native/components/List/Filters/SidebarDurationFilter";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React, useIntl } from "@/native/stash";

/** The criteria this plugin adds to Stash's scene set, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["released", "scene_state"]);

export type SceneFilterKit = FilterKit;

export function useSceneFilter(props: SceneFilterHost): SceneFilterKit {
  const intl = useIntl();
  return useFilterKit({
    filter: props.filter,
    total: props.total,
    apply: props.apply,
    entityResults: entityResults(props.endpoint, props.scope),
    pluginCriteria: PLUGIN_CRITERIA,
    sections: (filter, setFilter) => {
      const options = sceneFilterOptions(filter);
      return (
        <>
          <ReleasedSection filter={filter} setFilter={setFilter} />
          <SceneStateSection filter={filter} setFilter={setFilter} />
          <LibrarySection filter={filter} setFilter={setFilter} />
          <EntitySection
            kind="studios"
            option={options.studios}
            filter={filter}
            setFilter={setFilter}
            endpoint={props.endpoint}
            scope={props.scope}
            title={intl.formatMessage({ id: "studios" })}
            singleValue
          />
          <EntitySection
            kind="performers"
            option={options.performers}
            filter={filter}
            setFilter={setFilter}
            endpoint={props.endpoint}
            scope={props.scope}
            title={intl.formatMessage({ id: "performers" })}
            singleValue={false}
          />
          <EntitySection
            kind="tags"
            option={options.tags}
            filter={filter}
            setFilter={setFilter}
            endpoint={props.endpoint}
            scope={props.scope}
            title={intl.formatMessage({ id: "tags" })}
            singleValue={false}
          />
          <SidebarDurationFilter
            option={options.duration}
            filter={filter}
            setFilter={setFilter}
          />
        </>
      );
    },
  });
}

/** The sidebar's option objects, from the model's own list. */
function sceneFilterOptions(filter: ListFilterModel): {
  performers: CriterionOption;
  studios: CriterionOption;
  tags: CriterionOption;
  duration: CriterionOption;
} {
  const find = (type: string): CriterionOption => {
    const option = filter.options.criterionOptions.find(
      (candidate) => candidate.type === type
    );
    if (!option) throw new Error(`no criterion option for ${type}`);
    return option;
  };
  return {
    performers: find("performers"),
    studios: find("studios"),
    tags: find("tags"),
    duration: find("duration"),
  };
}

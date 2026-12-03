/**
 * The one place a scene list's filter is assembled.
 *
 * Every surface keeps its own page layer (search, sort, page, released), and
 * hands this hook the criteria model plus the endpoint its rows come from.
 * What comes back is everything the ported native stack needs: the toolbar's
 * filter button, the chips row, the dialog, and the sidebar's content and
 * visibility. The chrome itself lives in `filter-kit`; this module supplies
 * the scenes-specific sidebar body and the entity pickers.
 *
 * The model is the ported `ListFilterModel`, so a criterion has one
 * representation on screen and in the request (`makeFilter()`), whether it
 * was chosen in the dialog or in a sidebar section.
 */
import {
  entityResults,
  SceneFilterSections,
  sceneFilterOptions,
} from "./scene-sidebar";
import type { SceneFilterHost } from "./host";
import { type FilterKit, useFilterKit } from "./kit";
// biome-ignore lint/correctness/noUnusedImports: JSX needs React in scope.
import { React } from "@/native/stash";

/** The criteria this plugin adds to Stash's scene set, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["released", "scene_state", "cache"]);

export type SceneFilterProps = SceneFilterHost & {
  /**
   * Draw the release window and the scene state as sidebar sections. Every
   * list that carries both as criteria sets it: the Discover scenes lists,
   * the entity pages and the injected entity tab.
   */
  withSceneSets?: boolean;
  /**
   * The list's data scope cannot be chosen here (it is cache-only for a
   * reason): the cache criterion is not drawn in the sidebar or the dialog.
   */
  hideCache?: boolean;
};

export type SceneFilterKit = FilterKit;

export function useSceneFilter(props: SceneFilterProps): SceneFilterKit {
  return useFilterKit({
    filter: props.filter,
    total: props.total,
    apply: props.apply,
    entityResults: entityResults(props.endpoint, props.scope),
    hiddenTypes: props.hideCache ? ["cache"] : undefined,
    pluginCriteria: PLUGIN_CRITERIA,
    sections: (filter, setFilter) => (
      <SceneFilterSections
        filter={filter}
        setFilter={setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        options={sceneFilterOptions(filter)}
        withSceneSets={props.withSceneSets}
        hideCache={props.hideCache}
      />
    ),
  });
}

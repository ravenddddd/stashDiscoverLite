/**
 * The one place a scene list's filter is assembled.
 *
 * Every surface keeps its own page layer (search, sort, page, released), and
 * hands this hook the criteria model plus the endpoint its rows come from.
 * What comes back is everything the ported native stack needs: the toolbar's
 * filter button, the chips row, the dialog, and the sidebar's content and
 * visibility. The chrome itself lives in `../kit`, the sidebar body in
 * `./sidebar`, and the sections in `../sections` and the native ports.
 *
 * The model is the ported `ListFilterModel`, so a criterion has one
 * representation on screen and in the request (`makeFilter()`), whether it
 * was chosen in the dialog or in a sidebar section.
 */
import { SceneFilterSections } from "./sidebar";
import { entityResults } from "../sections";
import { sceneFilterOptions } from "./model";
import type { SceneFilterHost } from "../host";
import { type FilterKit, useFilterKit } from "../kit";
// biome-ignore lint/correctness/noUnusedImports: JSX needs React in scope.
import { React } from "@/native/stash";

/** The criteria this plugin adds to Stash's scene set, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["released", "scene_state"]);

export type SceneFilterProps = SceneFilterHost;

export type SceneFilterKit = FilterKit;

export function useSceneFilter(props: SceneFilterProps): SceneFilterKit {
  return useFilterKit({
    filter: props.filter,
    total: props.total,
    apply: props.apply,
    entityResults: entityResults(props.endpoint, props.scope),
    pluginCriteria: PLUGIN_CRITERIA,
    sections: (filter, setFilter) => (
      <SceneFilterSections
        filter={filter}
        setFilter={setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        options={sceneFilterOptions(filter)}
      />
    ),
  });
}

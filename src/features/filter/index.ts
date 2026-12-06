/**
 * The filter stack, as one feature.
 *
 * The list chrome (`kit`), the scenes surface, its sidebar, the criteria
 * helpers and the address codec all edit one `ListFilterModel`; a surface
 * imports the hook it draws and nothing else. The performers view keeps its
 * own surface under `features/performers`, on the same chrome.
 */
export type { FilterKit, FilterKitOptions } from "./kit";
export {
  type SceneFilterKit,
  type SceneFilterProps,
  useSceneFilter,
} from "./scenes";

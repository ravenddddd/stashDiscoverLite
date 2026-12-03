/**
 * The scene-list shell: the grid and the list view every scene list draws.
 *
 * The injected tab, the Discover page's lists and the entity pages share it;
 * each feature keeps only its own state, its address writing and the callbacks
 * a card click runs.
 */
export { SceneGrid, SceneListView, type ListTurn } from "./view";
export {
  type SceneListHandles,
  type SceneListWindow,
  useSceneList,
} from "./use-scene-list";

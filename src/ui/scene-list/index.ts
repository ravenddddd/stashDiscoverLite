/**
 * The film-list kit: the shell every scene list draws in, its toolbar, the
 * state panel, the card-width pass and the dialog's page-turn registry.
 *
 * The injected tab, the Discover page's lists and the entity pages share
 * these; each feature keeps only its own state, its address writing and the
 * callbacks a card click runs. Import from here rather than from a file
 * inside, so a piece can move without touching the callers.
 */
export { SceneGrid, SceneListView, type ListTurn } from "./view";
export { FilteredToolbar } from "./toolbar";
export { StatePanel, type StateKind } from "./state";
export { layoutCardGrid } from "./grid";
export {
  canTurnListPage,
  registerListPager,
  turnListPage,
  type ListPager,
} from "./pager";

import type { StashBox } from "@/config/boxes";
import type { MissingSceneItem } from "@/features/tab/data/types";

/**
 * The performer/studio tab's session state.
 *
 * One object because the render path reads almost all of it and the loading
 * path writes most of it; splitting it would mean threading a dozen setters
 * through both. It is deliberately not a store: it holds no behaviour, only
 * what the current scan has found and what the current view is showing.
 *
 * A field is reset when the entity changes, not when the tab is re-rendered —
 * the tab is re-created on navigation, and re-reading would lose the selection.
 */

export type EntityType = "performer" | "studio";
export type DisplayMode = "grid" | "list";
export type SortDirection = "ASC" | "DESC";
export type ViewState =
  | ""
  | "loading"
  | "content"
  | "empty"
  | "net-fail"
  | "no-ids"
  | "no-box"
  | "fatal"
  | "no-match";

export interface PerformerStashId {
  endpoint: string;
  stash_id: string;
}

export interface SessionState {
  // identity
  performerId: string | null;
  performerName: string;
  entityType: EntityType;
  // local library
  localStashIds: Record<string, unknown>;
  localSceneKeys: Record<string, boolean>;
  // loading
  loading: boolean;
  loadError: string;
  // fallback panel
  viewState: ViewState;
  errorKind: string;
  loadInitiated: boolean;
  allBoxes: StashBox[];
  performerStashIds: PerformerStashId[];
  boxFailed: Record<string, boolean>;
  boxStatus: Record<string, { ok: boolean; kind: string }>;
  boxFetched: Record<string, number>;
  droppedByWindow: number;
  windowRelaxed: boolean;
  preferredFallback: boolean;
  preferredBoxLabel: string;
  cfgRecentDays: number;
  cfgPreviewDays: number;
  // inline "look them up on the source"
  findOpen: boolean;
  findState: string;
  findResults: unknown[];
  findTerm: string;
  findFailures: unknown[];
  findMessage: string;
  findExpandedKey: string;
  findImageIdx: number;
  findBusyKey: string;
  findRowMsg: Record<string, unknown>;
  editWatching: boolean;
  editWatchMissing: boolean;
  _editTimer: ReturnType<typeof setTimeout> | null;
  // modal
  modal: unknown;
  modalDetail: unknown;
  modalLoading: boolean;
  // view
  perPage: number;
  currentPage: number;
  sortDir: SortDirection;
  zoom: number;
  displayMode: DisplayMode;
  refocusSearch: boolean;
  searchCaret: number | null;
  searchQuery: string;
  showIgnored: boolean;
  // windows and sources
  recentDays: number;
  previewDays: number;
  queryBoxes: StashBox[];
  boxStashIds: Record<string, string>;
  boxCursors: Record<string, number>;
  boxExhausted: Record<string, boolean>;
  boxPageSize: number;
  boxFetchedTotal: number;
  boxTotalCount: number;
  cachedMissing: MissingSceneItem[];
  allLoaded: boolean;
  loadingPage: boolean;
  localPerformerMaps: Record<string, Record<string, unknown>>;
}

export const sessionState: SessionState = {
  performerId: null,
  performerName: "",
  entityType: "performer",
  localStashIds: {},
  localSceneKeys: {},
  loading: false,
  loadError: "",
  viewState: "",
  errorKind: "",
  loadInitiated: false,
  allBoxes: [],
  performerStashIds: [],
  boxFailed: {},
  boxStatus: {},
  boxFetched: {},
  droppedByWindow: 0,
  windowRelaxed: false,
  preferredFallback: false,
  preferredBoxLabel: "",
  cfgRecentDays: 180,
  cfgPreviewDays: 7,
  findOpen: false,
  findState: "idle",
  findResults: [],
  findTerm: "",
  findFailures: [],
  findMessage: "",
  findExpandedKey: "",
  findImageIdx: 0,
  findBusyKey: "",
  findRowMsg: {},
  editWatching: false,
  editWatchMissing: false,
  _editTimer: null,
  modal: null,
  modalDetail: null,
  modalLoading: false,
  perPage: 40,
  currentPage: 1,
  sortDir: "DESC",
  zoom: 1,
  displayMode: "grid",
  refocusSearch: false,
  searchCaret: null,
  searchQuery: "",
  showIgnored: false,
  recentDays: 180,
  previewDays: 7,
  queryBoxes: [],
  boxStashIds: {},
  boxCursors: {},
  boxExhausted: {},
  boxPageSize: 100,
  boxFetchedTotal: 0,
  boxTotalCount: 0,
  cachedMissing: [],
  allLoaded: false,
  loadingPage: false,
  localPerformerMaps: {},
};

// The display mode is the one view preference that survives a reload. Stored
// per browser, not with the library: it is a reading preference, not data.
try {
  if (localStorage.getItem("sdrDisplayMode") === "list") {
    sessionState.displayMode = "list";
  }
} catch {
  // No storage (private window, blocked site data) — the grid is the default.
}

/** The state the renderer should show when nothing was published yet. */
export function currentViewState(): ViewState | "idle" {
  if (sessionState.viewState) return sessionState.viewState;
  return sessionState.loadInitiated ? "empty" : "idle";
}

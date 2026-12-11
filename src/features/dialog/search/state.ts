/**
 * The scene dialog's search slice: which scene a search belongs to and the
 * request the action row hands to the panel.
 *
 * The panel owns the results (they are its local state, and a rebuild of the
 * body is meant to drop them); this store is only the channel between the two
 * React roots plus the "search is running" flag the action row's button needs.
 */
import { create } from "zustand";
import type { QueryScene } from "./query";

export interface SearchResource {
  title?: string | null;
  indexer?: string | null;
  /** The indexer's Jackett id, for the per-site search. */
  indexer_id?: string;
  size?: number;
  size_human?: string | null;
  seeders?: number;
  leechers?: number;
  magnet?: string | null;
  link?: string | null;
  /** Lower-case btih, for cross-indexer dedupe (the backend already did it). */
  infohash?: string;
  /** Torznab downloadvolumefactor; 0 means freeleech, -1 unknown. */
  download_volume?: number;
  /** The release's publish time, as the indexer answered it. */
  pub_date?: string | null;
}

export interface SearchPayload {
  results?: SearchResource[];
  count?: number;
  truncated?: boolean;
  query?: string;
  /** The manager that answered (jackett/prowlarr/torznab). */
  provider?: string;
}

/** The panel's view of one answer: rows, counts and the query that produced them. */
export interface SearchResults {
  items: SearchResource[];
  count: number;
  /** How many rows the backend actually sent (for the truncation hint). */
  shown: number;
  truncated: boolean;
  query: string;
  /** The manager that answered this search, for a pushed row's provenance. */
  provider: string;
}

export interface SearchRequest {
  seq: number;
  /** Set only when the request carries a query of its own. */
  query: string | null;
}

export interface DialogSearchState {
  target: { item: unknown; scene: QueryScene } | null;
  request: SearchRequest | null;
  loading: boolean;
  /**
   * A search failed because Jackett could not be used (off, unconfigured or
   * unreachable). The action row hides its button until the settings change:
   * a button that can only fail is worse than no button.
   */
  indexerDown: boolean;
  /**
   * The providers this page session switched to, or null to follow the
   * settings. The dialog's "this search uses" line is a per-session choice,
   * never a settings write.
   */
  provider: string | null;
  downloader: string | null;
}

let nextSeq = 0;

export const useDialogSearch = create<DialogSearchState>(() => ({
  target: null,
  request: null,
  loading: false,
  indexerDown: false,
  provider: null,
  downloader: null,
}));

/** The state itself, for code that is not a component. */
export function getDialogSearchState(): DialogSearchState {
  return useDialogSearch.getState();
}

/**
 * The scene a search belongs to, from the store's target.
 *
 * The box id and the code are what a query is built from; a target without
 * either has no search to offer.
 */
export function currentSearchScene(
  target: DialogSearchState["target"]
): { endpoint: string; sceneId: string; code: string } | null {
  const item = target?.item as
    | { endpoint?: unknown; scene?: { id?: unknown; code?: unknown } }
    | null
    | undefined;
  const endpoint = String(item?.endpoint ?? "");
  const rawId = item?.scene?.id;
  const sceneId = rawId === undefined || rawId === null ? "" : String(rawId);
  if (!endpoint || !sceneId) return null;
  return {
    endpoint,
    sceneId,
    code: String(target?.scene?.code ?? item?.scene?.code ?? ""),
  };
}

export const subscribeDialogSearch = useDialogSearch.subscribe;

/** Back to the state before any scene: used by tests, never by the dialog. */
export function resetDialogSearch(): void {
  useDialogSearch.setState({
    target: null,
    request: null,
    loading: false,
    indexerDown: false,
    provider: null,
    downloader: null,
  });
}

/** A new scene: forget the previous results and request. */
export function openDialogSearch(item: unknown, scene: QueryScene): void {
  useDialogSearch.setState({
    target: { item, scene },
    request: null,
    loading: false,
  });
}

/** The detail arrived; queries now see its performers and dates. */
export function updateDialogSearchScene(scene: QueryScene): void {
  const state = useDialogSearch.getState();
  if (!state.target) return;
  useDialogSearch.setState({
    target: { item: state.target.item, scene },
  });
}

/** The "Search Resources" action. The panel picks the query up from here. */
export function requestDialogSearch(query: string | null = null): void {
  nextSeq += 1;
  useDialogSearch.setState({
    request: { seq: nextSeq, query: query?.trim() ? query : null },
    loading: true,
  });
}

/**
 * The session's "no downloader" choice, distinct from `null` (follow the
 * settings). Picking it hides the push for this dialog only; the settings'
 * switch is what decides whether a downloader may be used at all.
 */
export const DOWNLOADER_OFF = "off";

/** The reader switched a provider for this session; nothing is persisted. */
export function setDialogProvider(
  kind: "indexer" | "downloader",
  type: string
): void {
  useDialogSearch.setState(
    kind === "indexer" ? { provider: type } : { downloader: type }
  );
}

export function setSearchLoading(loading: boolean): void {
  if (useDialogSearch.getState().loading === loading) return;
  useDialogSearch.setState({ loading });
}

/** Jackett failed: remember it so the action row stops offering a search. */
export function setIndexerDown(down: boolean): void {
  if (useDialogSearch.getState().indexerDown === down) return;
  useDialogSearch.setState({ indexerDown: down });
}

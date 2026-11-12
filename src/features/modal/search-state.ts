/**
 * The scene modal's search slice: which scene a search belongs to, the request
 * the action row hands to the panel, and the notices both of them show.
 *
 * The panel owns the results (they are its local state, and a rebuild of the
 * body is meant to drop them); this store is only the channel between the two
 * React roots plus the "search is running" flag the action row's button needs.
 */
import { create } from "zustand";
import type { QueryScene } from "./search-query";

export interface SearchResource {
  title?: string | null;
  indexer?: string | null;
  /** The indexer's Jackett id, for the per-site search. */
  indexer_id?: string;
  tracker?: string | null;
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
}

export interface SearchRequest {
  seq: number;
  /** Set only when the request carries a query of its own. */
  query: string | null;
}

export interface SearchNotice {
  id: number;
  text: string;
  type: "info" | "error";
}

export interface ModalSearchState {
  target: { item: unknown; scene: QueryScene } | null;
  request: SearchRequest | null;
  loading: boolean;
  notices: SearchNotice[];
  /**
   * A search failed because Jackett could not be used (off, unconfigured or
   * unreachable). The action row hides its button until the settings change:
   * a button that can only fail is worse than no button.
   */
  indexerDown: boolean;
}

const NOTICE_MS = 5000;
const NOTICE_MAX = 3;

let nextSeq = 0;
let nextNoticeId = 1;

export const useModalSearch = create<ModalSearchState>(() => ({
  target: null,
  request: null,
  loading: false,
  notices: [],
  indexerDown: false,
}));

/** The state itself, for code that is not a component. */
export function getModalSearchState(): ModalSearchState {
  return useModalSearch.getState();
}

export const subscribeModalSearch = useModalSearch.subscribe;

/** Back to the state before any scene: used by tests, never by the modal. */
export function resetModalSearch(): void {
  useModalSearch.setState({
    target: null,
    request: null,
    loading: false,
    notices: [],
    indexerDown: false,
  });
}

/** A new scene: forget the previous results, request and notices. */
export function openModalSearch(item: unknown, scene: QueryScene): void {
  useModalSearch.setState({
    target: { item, scene },
    request: null,
    loading: false,
    notices: [],
  });
}

/** The detail arrived; queries now see its performers and dates. */
export function updateModalSearchScene(scene: QueryScene): void {
  const state = useModalSearch.getState();
  if (!state.target) return;
  useModalSearch.setState({
    target: { item: state.target.item, scene },
  });
}

/** The "Search Resources" action. The panel picks the query up from here. */
export function requestModalSearch(query: string | null = null): void {
  nextSeq += 1;
  useModalSearch.setState({
    request: { seq: nextSeq, query: query?.trim() ? query : null },
    loading: true,
  });
}

export function setSearchLoading(loading: boolean): void {
  if (useModalSearch.getState().loading === loading) return;
  useModalSearch.setState({ loading });
}

/** Jackett failed: remember it so the action row stops offering a search. */
export function setIndexerDown(down: boolean): void {
  if (useModalSearch.getState().indexerDown === down) return;
  useModalSearch.setState({ indexerDown: down });
}

export function dismissSearchNotice(id: number): void {
  useModalSearch.setState((state) => ({
    notices: state.notices.filter((notice) => notice.id !== id),
  }));
}

/** A transient line above the results (a failure, mostly). */
export function pushSearchNotice(
  text: string,
  type: SearchNotice["type"] = "info"
): void {
  const notice: SearchNotice = { id: nextNoticeId++, text, type };
  useModalSearch.setState((state) => ({
    notices: [...state.notices, notice].slice(-NOTICE_MAX),
  }));
  setTimeout(() => dismissSearchNotice(notice.id), NOTICE_MS);
}

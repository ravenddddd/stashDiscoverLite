/**
 * The scene modal's search slice: which scene a search belongs to, the request
 * the action row hands to the panel, and the notices both of them show.
 *
 * The panel owns the results (they are its local state, and a rebuild of the
 * body is meant to drop them); this module is only the channel between the two
 * React roots plus the "search is running" flag the action row's button needs.
 */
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

interface ModalSearchState {
  target: { item: unknown; scene: QueryScene } | null;
  request: SearchRequest | null;
  loading: boolean;
  notices: SearchNotice[];
}

const NOTICE_MS = 5000;
const NOTICE_MAX = 3;

let state: ModalSearchState = {
  target: null,
  request: null,
  loading: false,
  notices: [],
};
let nextSeq = 0;
let nextNoticeId = 1;
const listeners = new Set<() => void>();

function publish(next: Partial<ModalSearchState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function getModalSearchState(): ModalSearchState {
  return state;
}

export function subscribeModalSearch(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Back to the state before any scene: used by tests, never by the modal. */
export function resetModalSearch(): void {
  publish({
    target: null,
    request: null,
    loading: false,
    notices: [],
  });
}

/** A new scene: forget the previous results, request and notices. */
export function openModalSearch(item: unknown, scene: QueryScene): void {
  publish({
    target: { item, scene },
    request: null,
    loading: false,
    notices: [],
  });
}

/** The detail arrived; queries now see its performers and dates. */
export function updateModalSearchScene(scene: QueryScene): void {
  if (!state.target) return;
  publish({ target: { item: state.target.item, scene } });
}

/** The "Search Resources" action. The panel picks the query up from here. */
export function requestModalSearch(query: string | null = null): void {
  nextSeq += 1;
  publish({
    request: { seq: nextSeq, query: query?.trim() ? query : null },
    loading: true,
  });
}

export function setSearchLoading(loading: boolean): void {
  if (state.loading === loading) return;
  publish({ loading });
}

export function dismissSearchNotice(id: number): void {
  publish({ notices: state.notices.filter((notice) => notice.id !== id) });
}

/** A transient line above the results (a failure, mostly). */
export function pushSearchNotice(
  text: string,
  type: SearchNotice["type"] = "info"
): void {
  const notice: SearchNotice = { id: nextNoticeId++, text, type };
  publish({ notices: [...state.notices, notice].slice(-NOTICE_MAX) });
  setTimeout(() => dismissSearchNotice(notice.id), NOTICE_MS);
}

/**
 * The scene dialog's search slice: which scene a search belongs to and the
 * request the action row hands to the panel.
 *
 * The panel owns the results (they are its local state, and a rebuild of the
 * body is meant to drop them); this store is only the channel between the two
 * React roots plus the "search is running" flag the action row's button needs.
 */
import { create } from "zustand";
import { type IndexerIdentity, sameIdentity } from "@/config/indexer-identity";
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

/** An indexer's last known health, keyed by the identity that answered. */
export interface IndexerHealth extends IndexerIdentity {
  down: boolean;
}

export interface DialogSearchState {
  target: { item: unknown; scene: QueryScene } | null;
  request: SearchRequest | null;
  loading: boolean;
  /**
   * A search failed because Jackett could not be used (off, unconfigured or
   * unreachable). The record names the provider and configuration it is
   * about: the action row hides its button only while the dialog's own
   * identity matches, and a later answer (success or failure) updates it.
   */
  indexerHealth: IndexerHealth | null;
  /** Bumped by every open/close; a late answer from an older session is dropped. */
  generation: number;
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
  indexerHealth: null,
  generation: 0,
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
    indexerHealth: null,
    generation: 0,
    provider: null,
    downloader: null,
  });
}

/** A new scene: forget the previous results and request. */
export function openDialogSearch(item: unknown, scene: QueryScene): void {
  const state = useDialogSearch.getState();
  useDialogSearch.setState({
    target: { item, scene },
    request: null,
    loading: false,
    generation: state.generation + 1,
  });
}

/** The dialog closed: a late answer from its session has nothing to write. */
export function closeDialogSearch(): void {
  const state = useDialogSearch.getState();
  useDialogSearch.setState({
    request: null,
    loading: false,
    generation: state.generation + 1,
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
  const state = useDialogSearch.getState();
  useDialogSearch.setState(
    kind === "indexer"
      ? // A different indexer is a different session: its answer must not
        // clear the loading flag of the search that replaced it.
        { provider: type, generation: state.generation + 1 }
      : { downloader: type }
  );
}

export function searchGeneration(): number {
  return useDialogSearch.getState().generation;
}

/**
 * The loading flag belongs to the session that started the search: an answer
 * that lands after a new scene opened (or the dialog closed) does not touch
 * the one on screen now.
 */
export function setSearchLoading(
  loading: boolean,
  generation: number = searchGeneration()
): void {
  const state = useDialogSearch.getState();
  if (generation !== state.generation) return;
  if (state.loading === loading) return;
  useDialogSearch.setState({ loading });
}

/**
 * Jackett's health, remembered for the identity it was learned under.
 *
 * Any answer applies when it is about that identity, whichever panel it came
 * from: a failure hides the button for the same provider and configuration,
 * and a later success clears it again.
 */
export function setIndexerHealth(health: IndexerHealth): void {
  const state = useDialogSearch.getState();
  const previous = state.indexerHealth;
  if (
    previous &&
    sameIdentity(previous, health) &&
    previous.down === health.down
  ) {
    return;
  }
  useDialogSearch.setState({ indexerHealth: health });
}

/** Whether the last answer was a failure for this exact identity. */
export function indexerDownFor(
  health: IndexerHealth | null,
  identity: IndexerIdentity
): boolean {
  return !!health && sameIdentity(health, identity) && health.down;
}

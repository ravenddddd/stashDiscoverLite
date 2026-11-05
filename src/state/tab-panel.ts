/**
 * The fallback panels, mirrored for React.
 *
 * `revision` is bumped by the renderer on every publish. The inline lookup
 * block is still DOM and is rebuilt into a slot inside the panel; without a
 * per-render revision React would keep the previous copy when only the find
 * state changed.
 */

export type PanelKind =
  | "loading"
  | "idle"
  | "net-fail"
  | "no-box"
  | "no-ids"
  | "empty"
  | "ignored-hidden"
  | "no-match"
  | "fatal";

export interface PanelSource {
  name: string;
  dotKind: string;
  status: string;
  warn: boolean;
}

export interface PanelSourceButton {
  name: string;
  endpoint: string;
  primary: boolean;
}

export interface TabPanelState {
  visible: boolean;
  kind: PanelKind;
  sources: PanelSource[];
  progress: boolean;
  foundCount: number;
  errorText: string;
  editWatching: boolean;
  editWatchMissing: boolean;
  droppedByWindow: number;
  ignoredCount: number;
  searching: boolean;
  preferredFallback: boolean;
  preferredLabel: string;
  entityType: "performer" | "studio";
  sourceButtons: PanelSourceButton[];
  showFindEntry: boolean;
  findOpen: boolean;
  revision: number;
}

export interface TabPanelHandlers {
  onRetry(): void;
  onOpenSettings(): void;
  onClearSearch(): void;
  onOpenEditor(): void;
  onOpenBox(endpoint: string): void;
  onRelaxWindow(): void;
  onShowIgnored(): void;
  onToggleFind(): void;
  renderFindBlock(container: HTMLElement): void;
}

const INITIAL: TabPanelState = {
  visible: false,
  kind: "loading",
  sources: [],
  progress: false,
  foundCount: 0,
  errorText: "",
  editWatching: false,
  editWatchMissing: false,
  droppedByWindow: 0,
  ignoredCount: 0,
  searching: false,
  preferredFallback: false,
  preferredLabel: "",
  entityType: "performer",
  sourceButtons: [],
  showFindEntry: false,
  findOpen: false,
  revision: 0,
};

let state: TabPanelState = INITIAL;
const listeners = new Set<() => void>();
let handlers: Partial<TabPanelHandlers> = {};

export function getTabPanel(): TabPanelState {
  return state;
}

export function subscribeTabPanel(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setTabPanelHandlers(next: Partial<TabPanelHandlers>): void {
  handlers = { ...handlers, ...next };
}

export function getTabPanelHandlers(): Partial<TabPanelHandlers> {
  return handlers;
}

export function updateTabPanel(patch: Partial<TabPanelState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

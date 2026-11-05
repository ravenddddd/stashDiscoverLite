/**
 * The simple fallback panels, mirrored for React.
 *
 * Three panel states stay in the DOM for now (`no-ids`, `empty`,
 * `ignored-hidden`) because they host the inline lookup and the editor watch.
 * The rest — loading, net-fail, no-box, no-match, fatal — are pure presentation
 * and are rendered here.
 */

export type ReactPanelKind =
  | "loading"
  | "idle"
  | "net-fail"
  | "no-box"
  | "no-match"
  | "fatal";

export interface PanelSource {
  name: string;
  dotKind: string;
  status: string;
  warn: boolean;
}

export interface TabPanelState {
  visible: boolean;
  kind: ReactPanelKind;
  sources: PanelSource[];
  progress: boolean;
  foundCount: number;
  errorText: string;
}

export interface TabPanelHandlers {
  onRetry(): void;
  onOpenSettings(): void;
  onClearSearch(): void;
}

const INITIAL: TabPanelState = {
  visible: false,
  kind: "loading",
  sources: [],
  progress: false,
  foundCount: 0,
  errorText: "",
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
  const next: TabPanelState = { ...state, ...patch };
  if (
    next.visible === state.visible &&
    next.kind === state.kind &&
    next.progress === state.progress &&
    next.foundCount === state.foundCount &&
    next.errorText === state.errorText &&
    next.sources.length === state.sources.length &&
    next.sources.every((source, index) => source === state.sources[index])
  ) {
    return;
  }
  state = next;
  for (const listener of listeners) listener();
}

/**
 * The page of cards the grid renders.
 *
 * The renderer keeps ownership of filtering, paging and selection; it publishes
 * the visible page with a precomputed view model. The card's cover is still a
 * DOM builder reached through the handler bag; everything else (including the
 * hover popovers) is React.
 */
import type { SceneCardView } from "@/features/tab/data/scene-card-view";

export interface CardEntry {
  /** endpoint:scene id, the same key multi-select uses. */
  key: string;
  /** The original item; passed back unchanged to the handlers. */
  item: unknown;
  view: SceneCardView;
  selected?: boolean;
}

export interface TabCardsState {
  visible: boolean;
  cards: CardEntry[];
  zoom: number;
  revision: number;
}

export interface TabCardsHandlers {
  /** Selection mode opens the toggle; otherwise the modal. */
  onCard(item: unknown, element: Element | null): void;
  onSelectedChanged(item: unknown, selected: boolean, shiftKey: boolean): void;
  renderCover(container: HTMLElement, item: unknown): void;
  afterLayout(): void;
}

const INITIAL: TabCardsState = {
  visible: false,
  cards: [],
  zoom: 1,
  revision: 0,
};

let state: TabCardsState = INITIAL;
const listeners = new Set<() => void>();
let handlers: Partial<TabCardsHandlers> = {};

export function getTabCards(): TabCardsState {
  return state;
}

export function subscribeTabCards(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setTabCardsHandlers(next: Partial<TabCardsHandlers>): void {
  handlers = { ...handlers, ...next };
}

export function getTabCardsHandlers(): Partial<TabCardsHandlers> {
  return handlers;
}

export function updateTabCards(patch: Partial<TabCardsState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

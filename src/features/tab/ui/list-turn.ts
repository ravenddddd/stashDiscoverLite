/**
 * The tab's list, as the scene dialog's page edges see it.
 *
 * The dialog asks whichever list registered the card's grid to turn a page
 * (`ui/list-pager`); this is the tab's answer. A turn reads the page through
 * the controller, so `canTurn` has to be a plain number check — the dialog
 * decides whether to draw a live arrow before anything is read.
 */
import type { ListTurn } from "@/ui/scene-list";
import { flushSyncWork } from "@/ui/react";
import { goToPage } from "../controller";
import { missingPageCount } from "../data/sources";
import { requestTabRepaint } from "../data/runtime";
import { sessionState as _state } from "../state/session";

export function tabListTurn(): ListTurn {
  return {
    canTurn: (next: number) =>
      _state.tabActive && next >= 1 && next <= missingPageCount(),
    turnTo: async (next: number) => {
      await goToPage(next);
      // A failed read leaves the previous page's cards on screen; opening one
      // of them again would look like the dialog refused to move.
      if (_state.currentPage !== next || _state.loadError) {
        throw new Error("the page was not read");
      }
      // The read repainted on the way, but that paint only scheduled React:
      // the shell looks for the new page's cards the moment this resolves.
      flushSyncWork(() => requestTabRepaint());
    },
    // The pane is one list; anything outside it belongs to another surface.
    owns: (anchor: Element | null) => !!anchor?.closest?.(".sdl-tab-pane"),
  };
}

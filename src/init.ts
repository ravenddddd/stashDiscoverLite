/**
 * Plugin startup: the one place that wires the modules together.
 *
 * The order is deliberate: the i18n bridge first (the early UI re-renders on
 * the locale event), then the server store (its load starts before any tab is
 * injected), then the handlers the React surfaces call back through, then the
 * synchronous registrations, then the DOM watchers.
 */
import { installIntlBridge } from "./lib/i18n";
import { appUrl, discoverPerformerPath } from "./lib/url";
import { CATALOG_SYNCED_EVENT, PLUGIN_VERSION } from "./constants";
import { installDiscoverEntry } from "./features/discover/nav";
import { installSettingsCardLink } from "./features/settings-card";
import {
  canTurnDiscoverListPage,
  installDiscoverPage,
  turnDiscoverListPage,
} from "./features/discover/index";
import { setupObservers } from "./features/tab/watch";
import { syncStickyEnv } from "./features/discover/sticky";
import { sessionState as _state } from "./features/tab/state/session";
import { reload as reloadDecisions } from "./stores/decisions";
import { installSubscriptionUI } from "./features/entity/subscribe";
import { installNativeStateFilters } from "./features/entity/native-filters";
import { installBulkStateRow } from "./features/entity/bulk-state";
import { installEditFilterCard } from "./features/entity/edit-filter-card";
import {
  type ModalItem,
  installModalController,
  openModal,
} from "@/features/modal/controller";
import { setModalDetailsHandlers } from "@/features/modal/ui/details";
import { toast, installToastBridge } from "@/ui/toast";
import {
  flushPendingDecisionRepaint,
  showModalNotice,
  toggleIgnoreScene,
  toggleWantScene,
} from "@/features/tab/actions";
import { layoutCardGrid } from "@/ui/card-grid";
import { loadMissingScenes } from "./features/tab/controller";
import { setTabDataRenderer } from "./features/tab/data/runtime";
import { ensureTabInjected } from "@/features/tab/ui/inject";
import { renderTabContent } from "@/features/tab/ui/render";
import { setTabViewHandlers } from "@/features/tab/state/tab-view";
import { isPerformerPath } from "./features/tab/route";
import { runPluginOp } from "@/api/plugin-op";
import { runPluginTask, syncStatus } from "@/api/catalog";
import {
  type SelectionItem,
  selectionEnter as tabSelEnter,
  selectionHas as tabSelHas,
  getSelection,
  selectionToggle as tabSelToggle,
  setSelectionHandlers,
} from "./features/tab/selection";

/**
 * Make sure the resident sync worker is running.
 *
 * The worker is a detached process (see `backend/ops/sync_daemon.py`): it does
 * the scheduling and the crawling, so this call must not start any sync — it
 * only asks the host to bring the process up if it is not already there.
 */
function ensureSyncDaemon(): void {
  void runPluginOp({
    mode: "store",
    op: "sync.daemon",
    payload: { action: "ensure" },
  }).catch(() => {
    /* no store (Python missing): the plugin still works, without background sync */
  });
}

export function installPlugin(): void {
  // The i18n bridge goes first: the early UI re-renders on the locale event.
  installIntlBridge();
  // Stash's toast hook, reached through a patched bridge inside ToastProvider.
  installToastBridge();

  // Decisions live on the host (doc/schema.md). The load starts now, before
  // any tab is injected; an unavailable store leaves every answer as "none".
  void reloadDecisions();
  // The subscription switch on Stash's own performer and studio pages.
  installSubscriptionUI();
  // The state section in those pages' lists, through Stash's patch containers.
  installNativeStateFilters();
  // The state row inside Stash's bulk edit dialogs.
  installBulkStateRow();
  // The state card in Stash's "edit filters" dialog.
  installEditFilterCard();

  // The crawl is a Stash plugin task. Opening any Stash page is a chance to
  // notice the feed is due, so ask and dispatch `Sync`; `syncEnabled` only
  // governs the heartbeat, never this check.
  void syncStatus()
    .then((status) => (status?.due ? runPluginTask("Sync") : null))
    .catch(() => {
      /* no store (Python missing): the plugin still works, without sync */
    });

  // A page load brings the heartbeat up if the setting asks for it; it starts
  // nothing else.
  ensureSyncDaemon();

  // A sync pass writes into the catalog; the tab reads it again so the cards
  // reflect what was just fetched instead of waiting for the next visit.
  window.addEventListener(CATALOG_SYNCED_EVENT, () => {
    if (_state.performerId) loadMissingScenes();
  });

  // The React pane calls back for the two things still owned here: opening
  // the modal (or toggling a card in selection mode) and a selection change.
  setTabViewHandlers({
    onCard: (item, element) => {
      const target = item as ModalItem;
      if (getSelection().on) tabSelToggle(target as SelectionItem);
      else openModal(target, element);
    },
    onSelectedChanged: (item, selected, _shiftKey) => {
      const target = item as SelectionItem;
      if (!getSelection().on) tabSelEnter();
      if (tabSelHas(target) !== selected) tabSelToggle(target);
      renderTabContent();
    },
  });

  // The data layer repaints through here; see features/tab/data/runtime.ts.
  setTabDataRenderer(renderTabContent);

  setModalDetailsHandlers({
    onPerformer: (item, performer) => {
      // Always the plugin's own page — the box id is what it is keyed by, and
      // a performer in the library keeps a link to their local page there.
      const source = item as { endpoint?: string | null };
      window.open(
        appUrl(discoverPerformerPath(String(performer.id), source.endpoint)),
        "_blank",
        "noopener,noreferrer"
      );
    },
    toast: (text, options) => {
      toast(text, options);
    },
  });

  installModalController({
    ignore: (item) => {
      toggleIgnoreScene(item);
    },
    want: (item) => {
      toggleWantScene(item);
    },
    // One repaint for whatever was decided while the dialog was open.
    closed: () => {
      flushPendingDecisionRepaint();
    },
    // The edge of a page: whichever list registered the card's grid turns it
    // and hands back the card the dialog opens (the injected tab and the
    // page's lists register the same way, so the host is not asked).
    turnPage: (delta, anchor) => turnDiscoverListPage(delta, anchor),
    canTurn: (delta, anchor) => canTurnDiscoverListPage(delta, anchor),
    toast: (text, options) => {
      toast(text, options);
    },
  });

  // Multi-select owns its state and DOM (`features/tab/selection`); the
  // actions it cannot own are hooked up here.
  setSelectionHandlers({
    render: () => {
      renderTabContent();
    },
    loadMissing: () => {
      loadMissingScenes();
    },
    notice: (text, kind) => {
      showModalNotice(text, kind);
    },
    toast: (text, options) => toast(text, options),
  });

  // The Discover page's modules are part of this bundle; this wires the page
  // actions (data layer, toast, modal) once, before the route can render.
  installDiscoverPage();

  // The nav entry and the route register synchronously, in the same wave as
  // every other plugin's patches; the settings check only hides them after.
  installDiscoverEntry();

  // Also synchronous: the settings page is lazy, but the patch has to exist
  // before the first plugin card renders.
  installSettingsCardLink();

  function initPlugin(): void {
    console.log("[SDR] stashDiscover-ravend v" + PLUGIN_VERSION + " loaded");
    // The one marker the E2E smoke test polls: the plugin has no public
    // surface any more, and a data attribute is cheaper to check than a
    // console line.
    document.documentElement.dataset.sdrVersion = PLUGIN_VERSION;
    syncStickyEnv();
    // The nav bar is mounted by the SPA and may not be in the DOM on the
    // first pass; measure it again a few beats later.
    [400, 1200, 3000].forEach((t) => {
      setTimeout(syncStickyEnv, t);
    });
    setupObservers();
    let _resizeTimer: ReturnType<typeof setTimeout> | undefined;
    window.addEventListener("resize", () => {
      syncStickyEnv();
      clearTimeout(_resizeTimer);
      _resizeTimer = setTimeout(layoutCardGrid, 150);
    });
    // On rotation Stash moves the nav bar from the bottom to the top (or
    // back), and a resize event does not always follow; measure once more.
    window.addEventListener("orientationchange", () => {
      setTimeout(syncStickyEnv, 250);
    });
    if (isPerformerPath(window.location)) {
      setTimeout(ensureTabInjected, 300);
      setTimeout(ensureTabInjected, 1000);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPlugin);
  } else {
    initPlugin();
  }
}

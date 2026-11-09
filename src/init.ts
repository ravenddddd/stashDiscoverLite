/**
 * Plugin startup: the one place that wires the modules together.
 *
 * Everything here was once top-level code in `main.ts`. The order matters and
 * is the order below: the i18n bridge first (the early UI re-renders on the
 * locale event), then the server store (its load starts before any tab is
 * injected), then the handlers the React surfaces call back through, then the
 * synchronous registrations, then the DOM watchers and the page loader.
 */
import { installIntlBridge } from "./lib/i18n";
import { reconcileImages } from "./lib/image-cache";
import { appUrl, discoverPerformerPath } from "./lib/url";
import { CATALOG_SYNCED_EVENT, PLUGIN_VERSION } from "./constants";
import { installDiscoverEntry } from "./features/discover/nav";
import { installDiscoverPage } from "./discover/index";
import { setupObservers } from "./features/tab/watch";
import { syncStickyEnv } from "./features/discover/sticky";
import { sessionState as _state } from "./features/tab/state/session";
import { reload as reloadDecisions } from "./stores/decisions";
import { installSubscriptionUI } from "./features/entity/subscribe";
import { boxSceneUrl } from "@/lib/box-url";
import {
  type ModalItem,
  installModalController,
  openModal,
} from "@/features/modal/controller";
import { setModalDetailsHandlers } from "@/features/modal/ui/details";
import { toast } from "@/ui/toast";
import { showModalNotice, toggleIgnoreScene } from "@/features/tab/actions";
import { layoutCardGrid } from "@/ui/card-grid";
import { loadMissingScenes } from "./features/tab/controller";
import { setTabDataRenderer } from "./features/tab/data/runtime";
import { ensureTabInjected } from "@/features/tab/ui/inject";
import { renderTabContent } from "@/features/tab/ui/render";
import { setTabViewHandlers } from "@/features/tab/state/tab-view";
import { isPerformerPath } from "./features/tab/route";
import {
  type SelectionItem,
  selectionEnter as tabSelEnter,
  selectionHas as tabSelHas,
  getSelection,
  selectionToggle as tabSelToggle,
  setSelectionHandlers,
} from "./features/tab/selection";

/**
 * stashDiscover-ravend
 *
 * Adds a "Missing Scenes" tab to Stash performer pages. Discovers scenes
 * from configured stash-box instances that are NOT in the local library.
 *
 * stash-box GraphQL API:
 *   - queryScenes(input:{performers:{value:[id],modifier:INCLUDES},sort:DATE,direction:DESC})
 *   - scenes carry images[{url}] (covers + screenshots, flat array)
 *   - findScene(id) for full detail (director, production_date, urls.site, ...)
 *   - web URL = new URL(endpoint).origin + "/scenes/" + id
 *
 * Release windows:
 *   - recentDays: 0=unlimited, N=only scenes released within last N days
 */

import { runPluginOp } from "@/api/plugin-op";
import { runPluginTask, syncStatus } from "@/api/catalog";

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
  // The plugin's identity and its events live in src/constants.ts.

  // ─── i18n ────────────────────────────────────────────────────────────────
  // Moved to src/lib/i18n.ts; the bridge is installed at the same point in
  // startup as before so the early UI still re-renders on the locale event.
  installIntlBridge();

  // ─── Server-side store ───────────────────────────────────────────────────
  // Decisions live on the host (doc/schema.md). The load starts now, before
  // any tab is injected; an unavailable store leaves every answer as "none".
  void reloadDecisions();
  // The subscription switch on Stash's own performer and studio pages.
  installSubscriptionUI();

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

  // The React pane calls back for the three things still owned here: opening
  // the modal, the DOM cover, and the grid layout pass.
  setTabViewHandlers({
    onCard: (item, element) => {
      const target = item as ModalItem;
      if (getSelection().on) tabSelToggle(target as SelectionItem);
      else openModal(target, element);
    },
    afterLayout: () => {
      layoutCardGrid();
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
      // A performer linked to the library opens their local page; one that
      // only exists on the source opens the plugin's performer page.
      const source = item as { endpoint?: string | null };
      if (performer.localId) {
        window.open(
          appUrl("/performers/" + performer.localId),
          "_blank",
          "noopener,noreferrer"
        );
        return;
      }
      window.open(
        appUrl(discoverPerformerPath(String(performer.id), source.endpoint)),
        "_blank",
        "noopener,noreferrer"
      );
    },
    toast: (text) => {
      toast(text);
    },
  });

  installModalController({
    openOnSource: (item) => {
      handleOpenInBox(item);
    },
    ignore: (item) => {
      toggleIgnoreScene(item);
    },
    toast: (text) => {
      toast(text);
    },
  });

  // Multi-select owns its state and DOM (src/features/tab/selection.ts); the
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

  // ─── Error classification ────────────────────────────────────────────────
  // Moved to src/lib/errors.ts. The request retries and 429 handling the
  // browser used to do live in backend/services/box.py now: the page talks to
  // no source.

  // ─── Base URL (sub-path deployments) ─────────────────────────────────────
  // Moved to src/lib/url.ts.

  // ─── GraphQL helpers ─────────────────────────────────────────────────────
  // Moved to src/api/stash.ts (Stash's own GraphQL).

  // ─── Config ───────────────────────────────────────────────────────────────
  // Moved to src/config/boxes.ts and src/config/settings.ts.

  // ─── Date helpers (local calendar date, not UTC) ────────────────────────
  // Moved to src/lib/dates.ts.

  // ─── State ────────────────────────────────────────────────────────────────

  // The session state object lives in src/features/tab/state/session.ts.

  // ─── URL / page detection ─────────────────────────────────────────────────
  // Moved to src/features/tab/route.ts.

  // ─── Data loading ─────────────────────────────────────────────────────────
  // Moved to src/features/tab/data/{local,sources,paging}.ts.

  // ─── Tab injection ────────────────────────────────────────────────────────
  // Moved to src/features/tab/ui/inject.ts.

  // ─── Fallback state panel ─────────────────────────────────────────────────
  // Every non-content state (scanning / unreachable source / performer without a
  // linked stash-box ID / nothing left to discover) renders as one panel instead
  // of bare text, so the tab never just looks frozen.  Convention: solid buttons
  // are actions, outlined chips are status.

  // ─── Modal action buttons ────────────────────────────────────────────────
  // The scene modal's action row is React (src/features/modal/ui/actions.tsx).
  // There is no per-performer ignore any more (v20): an ignore is one scene on
  // one source, and entity-level marks are a backlog item (doc/todo.md #10).

  // ─── Scene rendering ─────────────────────────────────────────────────────
  // The card is the shared React component (src/ui/scene-card.tsx); the zoom
  // layout the tab's grids follow is src/ui/card-grid.ts — the Discover page
  // imports it too.

  reconcileImages();

  // The scene modal's lifecycle lives in features/modal/controller.ts.

  // ─── Action: ignore one scene (§C8 / §5.2) ───────────────────────────────

  // ─── Action: Open in box ─────────────────────────────────────────────────

  function handleOpenInBox(item: ModalItem) {
    const url = boxSceneUrl(
      String(item.endpoint ?? ""),
      String(item.scene.id ?? "")
    );
    window.open(url, "_blank", "noopener,noreferrer");
  }

  // ─── Search notices ──────────────────────────────────────────────────────
  // The search panel, the action row and the ignore flow are React modules now
  // (src/features/modal/search-*). What remains here is the one notice helper
  // the rest of this file still calls.

  // ─── Observers / init ─────────────────────────────────────────────────────
  // Moved to src/features/tab/watch.ts.

  // ─── Discover page ───────────────────────────────────────────────────────
  // Its modules are part of this bundle; installDiscoverPage() wires the page
  // actions (data layer, toast, modal) once, before the route can render.
  installDiscoverPage();

  // ─── Discover nav entry + route shell (synchronous top-level registration) ─
  // ─── Discover page: nav entry, route, switch ─────────────────────────────
  // Moved to src/features/discover/{nav,loader,sticky}.ts. The nav entry and
  // the route must still register synchronously, in the same wave as every
  // other plugin's patches; the settings check only hides them afterwards.
  installDiscoverEntry();

  function initPlugin() {
    console.log("[SDR] stashDiscover-ravend v" + PLUGIN_VERSION + " loaded");
    // The one marker the E2E smoke test polls: the plugin has no public
    // surface any more, and a data attribute is cheaper to check than a
    // console line.
    document.documentElement.dataset.sdrVersion = PLUGIN_VERSION;
    syncStickyEnv();
    // 顶栏是 SPA 挂载的，首次可能还不在 DOM 里 → 隔几拍再量两次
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
    // 横竖屏切换时 Stash 把导航栏从底部挪到顶部（或反过来），resize 不一定
    // 每次都跟着来，单独再量一次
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

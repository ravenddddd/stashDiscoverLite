/**
 * Plugin startup: the one place that wires the modules together.
 *
 * The order is deliberate: the i18n bridge first (the early UI re-renders on
 * the locale event), then the backend probe (its answer gates the tab and the
 * entity-page patches), then the handlers the React surfaces call back
 * through, then the synchronous registrations, then the DOM watchers.
 */
import { installIntlBridge } from "./lib/i18n";
import { appUrl, discoverPerformerPath } from "./lib/url";
import { PLUGIN_VERSION } from "./constants";
import { installDiscoverEntry } from "./features/discover/nav";
import { installNativeSettingsCardLink } from "./features/settings/native-card";
import { installDiscoverPage } from "./features/discover/index";
import { setupObservers } from "./features/discover-tab/watch";
import { syncStickyEnv } from "./features/discover/sticky";
import { reloadDecisions } from "./stores/decisions";
import { getBackendHealth, setBackendHealth } from "./stores/backend-health";
import { readPluginSettings } from "@/config/plugin-settings";
import { installUiLocale } from "@/config/ui-locale";
import { installNativePages } from "./features/entity/native-pages";
import { installNativeStateFilters } from "./features/entity/filter/patches";
import { installBulkStateRow } from "./features/entity/state/bulk";
import { installEditFilterCard } from "./features/entity/filter/dialog";
import {
  type DialogItem,
  installDialogController,
  openSceneDialog,
} from "@/features/dialog/controller";
import { setDialogDetailsHandlers } from "@/features/dialog/details/state";
import { toast, installToastBridge } from "@/ui/toast";
import {
  flushPendingDecisionRepaint,
  setTabDecisionRepaint,
  toggleIgnoreScene,
  toggleWantScene,
} from "@/features/dialog/decisions";
import { requestTabRepaint } from "@/features/discover-tab/data/runtime";
import { ensureTabInjected } from "@/features/discover-tab/ui/inject";
import { setTabHandlers } from "@/features/discover-tab/state/handlers";
import { isPerformerPath } from "./features/discover-tab/route";
import { isDiscoverPath } from "./features/discover/address";
import { isMissingPython } from "@/api/plugin-op";
import { runPluginTask, syncStatus } from "@/api/tasks";
import { mediaDaemon, syncDaemon } from "@/api/daemon";

/** Sticky-header measurements after the SPA mounts the nav bar. */
const STICKY_MEASURE_DELAYS = [400, 1200, 3000] as const;

/** Tab injections after the probe answered; the second retries a late mount. */
const TAB_INJECT_DELAYS = [300, 1000] as const;

/** A rotation can move the nav bar without a resize event following. */
const ORIENTATION_REMEASURE_MS = 250;

/**
 * Make sure the resident sync worker is running.
 *
 * The worker is a detached process (see `backend/ops/daemons.py`): it does
 * the scheduling and the crawling, so this call must not start any sync — it
 * only asks the host to bring the process up if it is not already there.
 */
function ensureSyncWorker(): void {
  void syncDaemon("ensure").catch(() => {
    /* no store (Python missing): the plugin still works, without background sync */
  });
}

/**
 * Make sure the media worker is running.
 *
 * A second detached process (see `backend/ops/daemons.py`): it polls the
 * downloader and runs the imports. No setting gates it — a pushed download's
 * progress and a manual import both need it — so a page load always asks for
 * it, and the settings page only reports whether it answered.
 */
function ensureMediaWorker(): void {
  void mediaDaemon("ensure").catch(() => {
    /* no store (Python missing): the download view simply does not move */
  });
}

export function installPlugin(): void {
  // The i18n bridge goes first: the early UI re-renders on the locale event.
  installIntlBridge();
  // The settings store announces a language change; this subscriber must be
  // registered before any React surface mounts so it applies first.
  installUiLocale();
  // The interface language and the dialog's reading preferences are UI
  // preferences with no backend dependency: read them now, so a language
  // chosen for the plugin applies even on a host without Python.
  void readPluginSettings().catch(() => undefined);
  // Stash's toast hook, reached through a patched bridge inside ToastProvider.
  installToastBridge();

  // One store op answers whether the Python half exists; the probe costs
  // nothing extra and runs on every page. The entity page UI installs only
  // after it answers, so a missing interpreter leaves the native pages
  // untouched and the plugin page shows BackendMissing.
  //
  // Only the Discover page dispatches a due Sync from the page load: the
  // reader is there looking at the feed. A browse of the library should not
  // start a crawl behind their back; the resident worker still does, when
  // the reader left it on.
  const backendReady = syncStatus().then(
    (status) => {
      markBackendOk();
      if (status?.due && isDiscoverPath(window.location.pathname)) {
        void runPluginTask("Sync");
      }
      return status;
    },
    (error: unknown) => {
      if (isMissingPython(error)) {
        setBackendHealth("missing");
        return null;
      }
      markBackendOk();
      return null;
    }
  );

  /** The backend answered: record it, then install what needs it. */
  function markBackendOk(): void {
    setBackendHealth("ok");
    try {
      installBackendUi();
    } catch (e) {
      console.warn("[SDL] backend UI install failed:", e);
    }
  }

  /** The surfaces that need the backend, installed once it answers. */
  function installBackendUi(): void {
    // Decisions live on the host (doc/schema.md).
    void reloadDecisions();
    // The subscription switch on Stash's own performer and studio pages.
    installNativePages();
    // The state section in those pages' lists, through Stash's patch containers.
    installNativeStateFilters();
    // The state row inside Stash's bulk edit dialogs.
    installBulkStateRow();
    // The state card in Stash's "edit filters" dialog.
    installEditFilterCard();
    // A page load brings the heartbeat up if the setting asks for it.
    ensureSyncWorker();
    // The media worker has no switch: progress and imports need it alive.
    ensureMediaWorker();
  }

  // The React pane calls back for the one thing still owned here: opening the
  // scene dialog for a card.
  setTabHandlers({
    onCard: (item) => {
      openSceneDialog(item as DialogItem);
    },
  });
  // A decision made in the dialog repaints the tab through the dialog's own
  // pending-repaint path; the tab hands it the callback it needs.
  setTabDecisionRepaint(requestTabRepaint);

  setDialogDetailsHandlers({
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
  });

  installDialogController({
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
    toast: (text, options) => {
      toast(text, options);
    },
  });

  // The Discover page's modules are part of this bundle; this wires the page
  // actions (data layer, toast, modal) once, before the route can render.
  installDiscoverPage();

  // The nav entry and the route register synchronously, in the same wave as
  // every other plugin's patches; the settings check only hides them after.
  installDiscoverEntry();

  // Also synchronous: the settings page is lazy, but the patch has to exist
  // before the first plugin card renders.
  installNativeSettingsCardLink();

  /**
   * The DOM is ready: mark the bundle, measure the nav bar, and wait for the
   * probe before the watchers (a page without Python gets no tab).
   */
  function start(): void {
    console.log("[SDL] stashDiscoverLite v" + PLUGIN_VERSION + " loaded");
    // The one marker the E2E smoke test polls: the plugin has no public
    // surface any more, and a data attribute is cheaper to check than a
    // console line.
    document.documentElement.dataset.sdlVersion = PLUGIN_VERSION;
    syncStickyEnv();
    // The nav bar is mounted by the SPA and may not be in the DOM on the
    // first pass; measure it again a few beats later.
    for (const delay of STICKY_MEASURE_DELAYS) {
      setTimeout(syncStickyEnv, delay);
    }
    // The tab watchers and the first injection wait for the probe: a page
    // without Python must not get a tab. The nav measurement above does not
    // depend on the backend and stays synchronous.
    void backendReady.then(() => {
      if (getBackendHealth() !== "ok") return;
      setupObservers();
      if (isPerformerPath(window.location)) {
        for (const delay of TAB_INJECT_DELAYS) {
          setTimeout(ensureTabInjected, delay);
        }
      }
    });
    window.addEventListener("resize", () => {
      syncStickyEnv();
    });
    // On rotation Stash moves the nav bar from the bottom to the top (or
    // back), and a resize event does not always follow; measure once more.
    window.addEventListener("orientationchange", () => {
      setTimeout(syncStickyEnv, ORIENTATION_REMEASURE_MS);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}

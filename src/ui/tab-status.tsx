/**
 * The first React-owned piece of the tab: a one-line status bar above the card
 * grid, with the catalog sync trigger.
 *
 * It is mounted on a stable child of the pane, so the DOM renderer can keep
 * clearing its own container without touching this subtree. That is the pattern
 * the rest of the tab will follow as it moves: React owns a surface, the old
 * renderer owns less of the pane each time.
 */
import { CATALOG_SYNCED_EVENT } from "../constants";
import { t } from "../lib/i18n";
import {
  getTabStatus,
  subscribeTabStatus,
  updateTabStatus,
} from "../state/tab-status";
import { runCatalogSync } from "../sync/catalog-sync";
import { React, getReactDOMClient, hasReact } from "./react";

const SYNC_PAGES_PER_CLICK = 50;

export function TabStatus(): unknown {
  const state = React.useSyncExternalStore(
    subscribeTabStatus,
    getTabStatus,
    getTabStatus
  );

  function startSync(): void {
    if (state.syncing) return;
    updateTabStatus({ syncing: true, syncedPages: 0, syncError: "" });
    let completed = 0;
    runCatalogSync({
      maxPages: SYNC_PAGES_PER_CLICK,
      onProgress: () => {
        completed += 1;
        updateTabStatus({ syncedPages: completed });
      },
    })
      .then((summary) => {
        updateTabStatus({
          syncing: false,
          lastSyncedAt: Date.now(),
          syncError: summary.errors[0] ?? "",
        });
        if (summary.pages > 0) {
          try {
            window.dispatchEvent(new CustomEvent(CATALOG_SYNCED_EVENT));
          } catch {
            // The reload is best-effort.
          }
        }
      })
      .catch((error) => {
        updateTabStatus({
          syncing: false,
          syncError: (error as Error)?.message || String(error),
        });
      });
  }

  const label = state.syncing
    ? t("tab.status.syncing", { pages: state.syncedPages })
    : t("tab.status.sync");

  return (
    <div className="sdr-tab-status">
      <span className="sdr-tab-status-summary">
        {t("tab.status.summary", {
          scenes: state.sceneCount,
          sources: state.sourceCount,
        })}
      </span>
      {state.syncError ? (
        <span className="sdr-tab-status-error" title={state.syncError}>
          {t("tab.status.syncFailed")}
        </span>
      ) : null}
      <button
        type="button"
        className="sdr-btn sdr-btn-secondary sdr-btn-sm"
        disabled={state.syncing}
        onClick={startSync}
      >
        {label}
      </button>
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

/** Mount on an empty container; a previous root is released first. */
export function mountTabStatus(container: Element): void {
  unmountTabStatus();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  root = client.createRoot(container);
  root.render(React.createElement(TabStatus, null));
}

export function unmountTabStatus(): void {
  if (!root) return;
  root.unmount();
  root = null;
}

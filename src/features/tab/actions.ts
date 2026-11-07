/**
 * The two actions the tab and the scene modal share: ignoring a scene, and the
 * notice strip both use when one fails.
 *
 * The modal controller and the multi-select bar call in through
 * `installModalController` / `setSelectionHandlers`; the discover page has its
 * own ignore flow and does not come here.
 */
import type { MissingSceneItem } from "@/features/tab/data/catalog-tab";
import { isItemIgnored } from "@/features/tab/data/sources";
import { closeModal } from "@/features/modal/controller";
import { pushSearchNotice } from "@/features/modal/search-state";
import { renderTabContent } from "@/features/tab/ui/render";
import { type IgnoreSceneInput, dpIgnore } from "@/stores/ignore";
import { toast } from "@/ui/toast";

/**
 * Either the tab's catalog item or the scene modal's item; the ignore store
 * needs the scene, the endpoint and the images, and nothing else. The discover
 * page marks its own list items with `_dp`.
 */
type SceneLike = IgnoreSceneInput & { _dp?: boolean };

export function showModalNotice(text: string, type?: string): void {
  pushSearchNotice(text, type === "error" ? "error" : "info");
}

export function toggleIgnoreScene(item: SceneLike): void {
  // Undo lives in the ban button; this only performs the decision.
  if (isItemIgnored(item as unknown as MissingSceneItem)) {
    // Already in the ignore list: repeating the ignore is idempotent, but an
    // undo would also drop the earlier decision, so nothing happens.
    closeModal();
    toast("Already in the ignore list", { duration: 4000 });
    return;
  }
  const result = dpIgnore.ignoreScene(item);
  const scene = item.scene ?? {};
  const name = scene.title || scene.code || String(scene.id);
  if (!result.ok) {
    // A failed write must be spoken: the UI cannot say "ignored" when nothing
    // reached storage.
    showModalNotice(
      "Ignore failed: browser storage rejected the write",
      "error"
    );
    toast("Ignore failed: kept in memory only", { duration: 6000 });
    return;
  }

  closeModal();
  if (item._dp) {
    // Discover page: repaint the page so the filter runs again.
    try {
      window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
    } catch {
      /* a missing CustomEvent support is not worth failing the ignore */
    }
  } else {
    // The tab keeps the card and hides it through the filter, so "show ignored
    // temporarily" can bring it back.
    renderTabContent();
  }

  let message = `Ignored: ${name}`;
  if (result.dropped) {
    message += ` · cap reached, dropped ${result.dropped} oldest`;
  }
  toast(message, {
    actionText: "Undo",
    onAction: () => {
      if (result.key) dpIgnore.remove("scenes", result.key);
      try {
        window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
      } catch {
        /* nothing to restore if the event cannot be sent */
      }
      if (!item._dp) renderTabContent();
    },
  });
}

/**
 * The two actions the tab and the scene modal share: ignoring a scene, and the
 * notice strip both use when one fails.
 *
 * A decision is one row on the server (`decisions.set`), keyed by the source
 * and the scene; the UI's copy updates first so the card hides on the click.
 */
import type { MissingSceneItem } from "@/features/tab/data/catalog-tab";
import { isItemIgnored } from "@/features/tab/data/sources";
import { closeModal } from "@/features/modal/controller";
import { pushSearchNotice } from "@/features/modal/search-state";
import { renderTabContent } from "@/features/tab/ui/render";
import { clear, set } from "@/stores/decisions";
import { toast } from "@/ui/toast";

/**
 * Either the tab's catalog item or the scene modal's item. Both carry the
 * source on the item and the id on the scene.
 */
type SceneLike = {
  endpoint?: unknown;
  box?: unknown;
  scene?: unknown;
  _dp?: boolean;
};

function endpointOf(item: SceneLike): string {
  const box = item.box as { endpoint?: unknown } | undefined;
  return String(item.endpoint ?? box?.endpoint ?? "");
}

function sceneFields(item: SceneLike): {
  id: string;
  title?: string;
  code?: string;
} {
  const scene = (item.scene ?? {}) as {
    id?: string | number;
    title?: string | null;
    code?: string | null;
  };
  return {
    id: String(scene.id ?? ""),
    title: scene.title ?? undefined,
    code: scene.code ?? undefined,
  };
}

/** Fire the event the Discover page listens to (it repaints on it). */
function announce(): void {
  try {
    window.dispatchEvent(new CustomEvent("sdr:ignore-changed"));
  } catch {
    /* a missing CustomEvent support is not worth failing the ignore */
  }
}

export function showModalNotice(text: string, type?: string): void {
  pushSearchNotice(text, type === "error" ? "error" : "info");
}

export function toggleIgnoreScene(item: SceneLike): void {
  const endpoint = endpointOf(item);
  const scene = sceneFields(item);
  const sceneId = scene.id;
  if (!endpoint || !sceneId) return;

  // Undo lives in the ban button; this only performs the decision.
  if (isItemIgnored(item as unknown as MissingSceneItem)) {
    // Already in the ignore list: repeating the ignore is idempotent, but an
    // undo would also drop the earlier decision, so nothing happens.
    closeModal();
    toast("Already in the ignore list", { duration: 4000 });
    return;
  }

  const name = scene.title || scene.code || sceneId;
  void set("ignored", endpoint, sceneId).then((result) => {
    if (!result.ok) {
      showModalNotice("Ignore failed: the store rejected the write", "error");
      toast("Ignore failed: kept for this session only", { duration: 6000 });
      return;
    }

    closeModal();
    if (item._dp) announce();
    else renderTabContent();

    toast(`Ignored: ${name}`, {
      actionText: "Undo",
      onAction: () => {
        void clear("ignored", endpoint, sceneId).then(() => {
          announce();
          if (!item._dp) renderTabContent();
        });
      },
    });
  });
}

/** Put one ignored scene back (the ignored manager's restore button). */
export async function restoreIgnored(
  endpoint: string,
  sceneId: string
): Promise<boolean> {
  const result = await clear("ignored", endpoint, sceneId);
  if (result.ok) announce();
  return result.ok;
}

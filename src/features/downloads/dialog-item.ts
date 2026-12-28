/**
 * The scene-dialog item a ledger row opens, and how a refresh keeps it alive.
 *
 * The downloads page builds these once per row and registers the current
 * page's items for the dialog's walk. Polling replaces the rows every few
 * seconds, so the item's identity has to survive a refresh: the dialog's walk
 * looks its open card up in that list by identity, and a rebuilt item would
 * break the arrows while the ledger updates.
 */
import type { DownloadRow } from "@/api/downloads";
import type { DialogItem } from "@/features/dialog/controller";
import { boxNameForEndpoint } from "@/lib/box-name";
import { coverUrl, keyParts, rowTitle } from "./format";

/**
 * The scene-dialog item for a ledger row, or null when its key names no
 * source and scene. A row with no identity opens nothing, so the walk skips
 * it rather than stopping on a card that cannot open.
 */
export function downloadDialogItem(row: DownloadRow): DialogItem | null {
  const parts = keyParts(row.scene_key);
  if (!parts.endpoint || !parts.sceneId) return null;
  return syncDownloadDialogItem(
    {
      endpoint: parts.endpoint,
      scene: { id: parts.sceneId },
      images: [],
    },
    row
  );
}

/**
 * Refreshes a cached item from the latest ledger row in place.
 *
 * Mutating the existing object keeps its identity for the pager registry and
 * carries state that landed after the item was built, such as the local id of
 * a row imported while the dialog was open.
 */
export function syncDownloadDialogItem(
  item: DialogItem,
  row: DownloadRow
): DialogItem {
  const title = rowTitle(row);
  if (item.scene.title !== title) item.scene.title = title;
  const boxName = boxNameForEndpoint(String(item.endpoint ?? ""));
  if (item.boxName !== boxName) item.boxName = boxName;
  const cover = coverUrl(row);
  const current = item.images?.[0]?.url ?? "";
  if (cover !== current) item.images = cover ? [{ url: cover }] : [];
  const localId = String(row.local_id || "");
  if (localId) {
    if (item.state !== "owned" || item.localId !== localId) {
      item.state = "owned";
      item.localId = localId;
    }
  } else if ("state" in item || "localId" in item) {
    delete item.state;
    delete item.localId;
  }
  return item;
}

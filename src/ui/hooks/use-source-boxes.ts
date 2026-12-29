/**
 * The configured stash-box sources, for the toolbars that offer a pick.
 *
 * The settings come from the plugin-settings store, so a reorder on the
 * settings page repaints every source switch live. The supported boxes are
 * shared through source-rows: a remount paints from the cached snapshot,
 * while a probed source list republishes it for every mounted switch.
 */
import {
  getStashBoxes,
  stashBoxesSnapshot,
  subscribeStashBoxes,
} from "@/data/source-rows";
import type { SourceBox } from "@/config/source-order";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";

export interface SourceBoxes {
  settings: Record<string, unknown>;
  /** Null until the host has answered; an empty list is a real answer. */
  boxes: SourceBox[] | null;
}

export function useSourceBoxes(): SourceBoxes {
  const settings = usePluginSettings();
  const boxes = React.useSyncExternalStore(
    subscribeStashBoxes,
    stashBoxesSnapshot,
    stashBoxesSnapshot
  );
  React.useEffect(() => {
    // A toolbar remount reads the shared snapshot synchronously. This call
    // only fills an empty cache; concurrent callers share its in-flight
    // request, and probes republish the snapshot for every mounted hook.
    void getStashBoxes().catch(() => undefined);
  }, [boxes]);
  return { settings, boxes };
}

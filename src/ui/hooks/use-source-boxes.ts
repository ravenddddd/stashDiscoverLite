/**
 * The configured stash-box sources, for the toolbars that offer a pick.
 *
 * The settings come from the plugin-settings store, so a reorder on the
 * settings page repaints every source switch live. The boxes are one host
 * read per mount; both source switches ask the same two questions, so they
 * ask them here.
 */
import { getStashBoxes } from "@/data/source-rows";
import type { SourceBox } from "@/config/source-order";
import { React } from "@/ui/react";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";

export interface SourceBoxes {
  settings: Record<string, unknown>;
  /** Null until the host has answered; an empty list is a real answer. */
  boxes: SourceBox[] | null;
}

export function useSourceBoxes(): SourceBoxes {
  const settings = usePluginSettings();
  const [boxes, setBoxes] = React.useState<SourceBox[] | null>(null);
  const mounted = useMountedRef();
  React.useEffect(() => {
    getStashBoxes()
      .then((found) => {
        if (mounted.current) setBoxes(found as SourceBox[]);
      })
      .catch(() => {
        if (mounted.current) setBoxes([]);
      });
  }, []);
  return { settings, boxes };
}

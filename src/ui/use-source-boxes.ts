/**
 * The configured stash-box sources, for the toolbars that offer a pick.
 *
 * One settings read and one host read per mount. Both source switches (the
 * scenes toolbar's and the entity page's) ask the same question, so they ask
 * it here once.
 */
import { readPluginSettings } from "@/config/plugin-settings";
import { getStashBoxes } from "@/data/source-rows";
import type { SourceBox } from "@/config/source-order";
import { React } from "@/ui/react";

export interface SourceBoxes {
  settings: Record<string, unknown>;
  /** Null until the host has answered; an empty list is a real answer. */
  boxes: SourceBox[] | null;
}

export function useSourceBoxes(): SourceBoxes {
  const [settings, setSettings] = React.useState<Record<string, unknown>>({});
  const [boxes, setBoxes] = React.useState<SourceBox[] | null>(null);
  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((value) => {
        if (live) setSettings(value);
      })
      .catch(() => undefined);
    getStashBoxes()
      .then((found) => {
        if (live) setBoxes(found as SourceBox[]);
      })
      .catch(() => {
        if (live) setBoxes([]);
      });
    return () => {
      live = false;
    };
  }, []);
  return { settings, boxes };
}

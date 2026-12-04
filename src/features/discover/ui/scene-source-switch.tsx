// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Which source this list reads, when it is not the one the settings put first.
 *
 * The page layer of the source choice, and the toolbar's own button: the
 * pick rides in the address (`endpoint=…`) with the released and scene
 * filters, is forgotten with the page, and never touches this tab's session
 * pick — the head's `SourcePicker` keeps naming that one, so the two controls
 * say different things on purpose.
 *
 * The component reads the boxes and the settings itself, like the head's
 * picker: the toolbar is drawn before a dataset has answered.
 */
import { getStashBoxes } from "@/data/source-rows";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import {
  firstEnabledSource,
  orderedSources,
  type SourceBox,
} from "@/config/source-order";
import { sessionSource } from "@/stores/session-source";
import { boxNameForEndpoint } from "@/lib/box-name";
import { SourceSwitch } from "@/ui/source-switch";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { pageState } from "../state";

export function SceneSourceSwitch(): unknown {
  const settings = usePluginSettings();
  const [boxes, setBoxes] = React.useState<SourceBox[] | null>(null);

  React.useEffect(() => {
    let live = true;
    getStashBoxes()
      .then((value) => {
        if (live) setBoxes(value as SourceBox[]);
      })
      .catch(() => {
        if (live) setBoxes([]);
      });
    return () => {
      live = false;
    };
  }, []);

  if (!boxes) return null;
  // The settings' order, never the page's pick: choosing a source must not
  // reshuffle the menu under the pointer.
  const enabled = orderedSources(settings, boxes).filter(
    (entry) => entry.enabled
  );
  if (enabled.length < 2) return null;

  const current = firstEnabledSource(
    boxes,
    settings,
    pageState.sourceEndpoint || sessionSource()
  );
  if (!current) return null;

  const nameOf = (endpoint: string): string =>
    boxNameForEndpoint(
      endpoint,
      boxes.find((box) => box.endpoint === endpoint)?.name
    );

  return (
    <SourceSwitch
      id="sdl-dp-source"
      options={enabled.map((entry) => ({
        endpoint: entry.endpoint,
        name: nameOf(entry.endpoint),
      }))}
      value={current.endpoint}
      onPick={(endpoint) => pageActions().setSourceEndpoint?.(endpoint)}
    />
  );
}

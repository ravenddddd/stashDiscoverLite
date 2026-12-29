/**
 * Which source this list reads, when it is not the one the settings put first.
 *
 * The page layer of the source choice, and the toolbar's own button: the
 * pick rides in the address (`endpoint=…`) with the released and scene
 * filters, is forgotten with the page, and never touches the browser's pick —
 * the head's `SourcePicker` keeps naming that one, so the two controls say
 * different things on purpose.
 *
 * The component reads the boxes and the settings itself, like the head's
 * picker: the toolbar is drawn before a dataset has answered.
 */
import { firstEnabledSource, orderedSources } from "@/config/source-order";
import { useSourcePick } from "@/stores/source-pick";
import { boxNameForEndpoint } from "@/lib/box-name";
import { SourceSwitch } from "@/ui/source/source-switch";
import { useSourceBoxes } from "@/ui/hooks/use-source-boxes";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { pageActions } from "./context";
import { usePageStore } from "./state";

export function SceneSourceSwitch(): unknown {
  const { settings, boxes } = useSourceBoxes();
  const picked = useSourcePick((state) => state.endpoint);
  const pageSource = usePageStore((state) => state.navigation.sourceEndpoint);

  if (!boxes) return null;
  // The settings' order, never the page's pick: choosing a source must not
  // reshuffle the menu under the pointer.
  const enabled = orderedSources(settings, boxes).filter(
    (entry) => entry.enabled
  );
  if (enabled.length < 2) return null;

  const current = firstEnabledSource(boxes, settings, pageSource || picked);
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

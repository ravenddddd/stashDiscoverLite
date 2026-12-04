// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Which source this tab reads from, when it is not the first one in the
 * settings' order.
 *
 * The pick is a session fact (`stores/session-source.ts`): it holds for this
 * tab across reloads and leaves the settings — and other tabs — alone. The
 * button names that pick; the address's own source is the list's page layer,
 * named by the switch in each view's toolbar, and changing it leaves this
 * button alone. The menu lists the enabled ones, and choosing the one the
 * settings already put first clears the pick again.
 *
 * The component reads the boxes and the settings itself rather than being
 * handed the page's dataset answer: the head is drawn on views that load no
 * data (the settings view), and the source it names must not blink out there.
 */
import { getStashBoxes } from "@/data/source-rows";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import {
  firstEnabledSource,
  orderedSources,
  type SourceBox,
} from "@/config/source-order";
import { sessionSource, setSessionSource } from "@/stores/session-source";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { Tip } from "@/ui/tip";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
} from "@/native/stash";
import { React } from "@/ui/react";

interface PickerData {
  boxes: SourceBox[];
}

export function SourcePicker(props: {
  /** Re-read the page after the pick changed. */
  onChanged(): void;
}): unknown {
  const [data, setData] = React.useState<PickerData | null>(null);
  // Bumped after a pick, so the button re-reads the session it just wrote.
  const [tick, setTick] = React.useState(0);
  // Settings are React state now: a reorder in the settings page re-renders
  // this button with the new order.
  const settings = usePluginSettings();

  React.useEffect(() => {
    let live = true;
    getStashBoxes()
      .then((boxes) => {
        if (live) setData({ boxes: boxes as SourceBox[] });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!data) return null;
  void tick;

  // The head names this browser tab's session pick. The address's own source
  // belongs to the list's switch in the toolbar; naming it here too would
  // make the two controls change together, and the pick this button writes
  // would only be a third thing nobody sees.
  const pick = firstEnabledSource(data.boxes, settings, sessionSource());
  // The menu is the settings' order, never the session's: picking a source
  // must not reshuffle the list under the pointer.
  const enabled = orderedSources(settings, data.boxes).filter(
    (entry) => entry.enabled
  );
  // The button is an indicator as much as a control: it stays up whenever
  // there is a source to name, even if there is only one.
  if (!pick || !enabled.length) return null;

  // Choosing the source the settings already put first is the way back: the
  // pick exists to lift another source over it, and a pick that changes
  // nothing should not be remembered.
  const settingsFirst =
    firstEnabledSource(data.boxes, settings)?.endpoint ?? "";
  const nameOf = (endpoint: string): string =>
    boxNameForEndpoint(
      endpoint,
      data.boxes.find((box) => box.endpoint === endpoint)?.name
    );
  const choose = (endpoint: string): void => {
    setSessionSource(endpoint === settingsFirst ? "" : endpoint);
    setTick((value) => value + 1);
    props.onChanged();
  };

  return (
    <Dropdown className="sdl-source-pick">
      <Tip label={t("dp.shell.sourcePickHint")}>
        <DropdownToggle variant="secondary" id="sdl-source-pick-toggle">
          <span>{nameOf(pick.endpoint)}</span>
        </DropdownToggle>
      </Tip>
      <DropdownMenu>
        {enabled.map((entry) => (
          <DropdownItem
            key={entry.endpoint}
            active={entry.endpoint === pick.endpoint}
            onClick={() => choose(entry.endpoint)}
          >
            {nameOf(entry.endpoint)}
          </DropdownItem>
        ))}
      </DropdownMenu>
    </Dropdown>
  );
}

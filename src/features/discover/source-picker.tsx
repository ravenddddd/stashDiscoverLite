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
import { firstEnabledSource, orderedSources } from "@/config/source-order";
import { sessionSource, setSessionSource } from "@/stores/session-source";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import { Tip } from "@/ui/tip";
import { useSourceBoxes } from "@/ui/use-source-boxes";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
} from "@/native/stash";
import { React } from "@/ui/react";

export function SourcePicker(props: {
  /** Re-read the page after the pick changed. */
  onChanged(): void;
}): unknown {
  // Bumped after a pick, so the button re-reads the session it just wrote.
  const [, bump] = React.useReducer(
    (value: number, _action: undefined) => value + 1,
    0
  );
  // The settings are React state (a reorder repaints this button) and the
  // boxes are the host's answer, read once per mount.
  const { settings, boxes } = useSourceBoxes();

  if (!boxes) return null;

  // The head names this browser tab's session pick. The address's own source
  // belongs to the list's switch in the toolbar; naming it here too would
  // make the two controls change together, and the pick this button writes
  // would only be a third thing nobody sees.
  const pick = firstEnabledSource(boxes, settings, sessionSource());
  // The menu is the settings' order, never the session's: picking a source
  // must not reshuffle the list under the pointer.
  const enabled = orderedSources(settings, boxes).filter(
    (entry) => entry.enabled
  );
  // The button is an indicator as much as a control: it stays up whenever
  // there is a source to name, even if there is only one.
  if (!pick || !enabled.length) return null;

  // Choosing the source the settings already put first is the way back: the
  // pick exists to lift another source over it, and a pick that changes
  // nothing should not be remembered.
  const settingsFirst = firstEnabledSource(boxes, settings)?.endpoint ?? "";
  const nameOf = (endpoint: string): string =>
    boxNameForEndpoint(
      endpoint,
      boxes.find((box) => box.endpoint === endpoint)?.name
    );
  const choose = (endpoint: string): void => {
    setSessionSource(endpoint === settingsFirst ? "" : endpoint);
    bump(undefined);
    props.onChanged();
  };

  return (
    <Dropdown className="sdl-source-pick">
      <Tip label={t("sdl.filter.source.switch")}>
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

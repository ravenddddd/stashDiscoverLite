// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The released filter at the session level.
 *
 * The toolbar's button writes the page's address and forgets the choice with
 * the page; the settings row is the saved default. This button sits between
 * them: it names what this browser tab uses, holds across reloads, and is gone
 * when the tab closes. Clicking it also drops the address's own `upcoming`
 * parameter — otherwise the page layer would keep answering, and the button
 * would look dead on the very page it was pressed on.
 */
import {
  defaultIncludeUpcoming,
  sessionIncludeUpcoming,
  setSessionIncludeUpcoming,
} from "@/config/released-preference";
import { t } from "@/lib/i18n";
import {
  Button,
  faCalendarCheck,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { usePluginSettings } from "@/ui/use-plugin-settings";

export function ReleasedPicker(): unknown {
  const settings = usePluginSettings();
  const fallback = defaultIncludeUpcoming(settings);
  // The session layer's own answer: its pick, or the default it follows.
  const includeUpcoming = sessionIncludeUpcoming() ?? fallback;
  const releasedOnly = !includeUpcoming;
  const label = t(
    releasedOnly
      ? "dp.shell.releasedSession"
      : "dp.shell.releasedSessionUpcoming"
  );

  const flip = (): void => {
    const next = !includeUpcoming;
    // Only a value that differs from the default is worth remembering; one
    // that agrees with it means "follow the default" again.
    setSessionIncludeUpcoming(next === fallback ? null : next);
    pageActions().setIncludeUpcoming?.(null);
  };

  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdl-released-session-tip">{label}</Tooltip>}
    >
      <Button
        variant={releasedOnly ? "primary" : "secondary"}
        className="sdl-released-session"
        aria-pressed={releasedOnly}
        aria-label={label}
        onClick={flip}
      >
        <Icon icon={faCalendarCheck} />
      </Button>
    </OverlayTrigger>
  );
}

// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The scene filter at the session level.
 *
 * The toolbar's button writes the page's address and forgets the choice with
 * the page; the settings row is the saved default. This button sits between
 * them: it names what this browser tab uses, holds across reloads, and is gone
 * when the tab closes. Clicking it also drops the address's own `state`
 * parameter — otherwise the page layer would keep answering, and the button
 * would look dead on the very page it was pressed on.
 */
import {
  defaultSceneState,
  effectiveSceneState,
  nextSceneState,
  setSessionSceneState,
} from "@/config/scene-state";
import { t } from "@/lib/i18n";
import { Button, Icon, OverlayTrigger, Tooltip } from "@/native/stash";
import { STATE_LOOK } from "@/ui/state-filter-button";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { pageState as state } from "../state";
import { usePluginSettings } from "../use-plugin-settings";

export function SceneStatePicker(): unknown {
  const settings = usePluginSettings();
  const current = effectiveSceneState(state.sceneState, settings);
  const look = STATE_LOOK[current];
  const label = t(`dp.shell.sceneSession.${current}`);

  const flip = (): void => {
    const next = nextSceneState(current);
    // Only a value that differs from the default is worth remembering; one
    // that agrees with it means "follow the default" again.
    setSessionSceneState(next === defaultSceneState(settings) ? null : next);
    pageActions().setSceneState?.(null);
  };

  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdr-scene-session-tip">{label}</Tooltip>}
    >
      <Button
        variant={look.variant}
        className="sdr-state-toggle"
        aria-label={label}
        onClick={flip}
      >
        <Icon icon={look.icon} />
      </Button>
    </OverlayTrigger>
  );
}

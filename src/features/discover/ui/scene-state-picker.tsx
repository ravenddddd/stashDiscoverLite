// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The scene filter at the session level.
 *
 * The toolbar's select writes the list's `scene_state` criterion and forgets
 * the choice with the list; the settings row is the saved default. This
 * button sits between them: it names what this browser tab uses, holds across
 * reloads, and is gone when the tab closes. Clicking it drops the page layer,
 * so the criterion is rewritten from this pick and the setting.
 *
 * It names the session layer only — its pick, or the default it follows — so
 * a page-layer press in the toolbar does not appear to move this button. That
 * is the released filter's rule too (`released-picker`).
 */
import {
  defaultSceneState,
  nextSceneState,
  sessionSceneState,
  setSessionSceneState,
} from "@/config/scene-state";
import { t } from "@/lib/i18n";
import { Button, Icon, OverlayTrigger, Tooltip } from "@/native/stash";
import { STATE_LOOK } from "@/ui/state-filter-button";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { usePluginSettings } from "@/ui/use-plugin-settings";

export function SceneStatePicker(): unknown {
  const settings = usePluginSettings();
  const fallback = defaultSceneState(settings);
  // The session layer's own answer, not the one in use: the page layer is the
  // toolbar's business.
  const current = sessionSceneState() ?? fallback;
  const look = STATE_LOOK[current];
  const label = t(`dp.shell.sceneSession.${current}`);

  const flip = (): void => {
    const next = nextSceneState(current);
    // Only a value that differs from the default is worth remembering; one
    // that agrees with it means "follow the default" again.
    setSessionSceneState(next === fallback ? null : next);
    pageActions().setSceneState?.(null);
  };

  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdl-scene-session-tip">{label}</Tooltip>}
    >
      <Button
        variant={look.variant}
        className="sdl-state-toggle"
        aria-label={label}
        onClick={flip}
      >
        <Icon icon={look.icon} />
      </Button>
    </OverlayTrigger>
  );
}

// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Cache-only at the session level.
 *
 * The toolbar switch is the page layer; the settings row is the saved default.
 * This button sits between them, the same way the released and scene pickers
 * do: it names what this browser tab uses, holds across reloads, and is gone
 * when the tab closes. Clicking it drops the page layer, so the list's
 * `cache` criterion is rewritten from this pick and the setting.
 */
import {
  cacheOnlyForced,
  defaultCacheOnly,
  sessionCacheOnly,
  setSessionCacheOnly,
} from "@/config/cache-preference";
import { effectiveSceneState } from "@/config/scene-state";
import { t } from "@/lib/i18n";
import {
  Button,
  faHardDrive,
  Icon,
  OverlayTrigger,
  Tooltip,
} from "@/native/stash";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { usePluginSettings } from "@/ui/use-plugin-settings";

export function CachePicker(): unknown {
  const settings = usePluginSettings();
  const fallback = defaultCacheOnly(settings);
  // This tab's scene filter, page layer aside: a wanted or ignored pick makes
  // every list read the decisions, so the switch names that instead.
  const forced = cacheOnlyForced(effectiveSceneState(null, settings));
  const cacheOnly = forced ? true : (sessionCacheOnly() ?? fallback);
  const label = forced
    ? t("dp.cache.locked")
    : t(cacheOnly ? "dp.cache.on" : "dp.cache.off");

  const flip = (): void => {
    const next = !cacheOnly;
    setSessionCacheOnly(next === fallback ? null : next);
    pageActions().setCacheOnly?.(null);
  };

  if (forced) {
    return (
      <OverlayTrigger
        overlay={<Tooltip id="sdl-cache-session-tip">{label}</Tooltip>}
      >
        <span className="sdl-locked-toggle">
          <Button
            variant="primary"
            className="sdl-cache-toggle"
            aria-pressed={true}
            aria-label={label}
            disabled
          >
            <Icon icon={faHardDrive} />
          </Button>
        </span>
      </OverlayTrigger>
    );
  }

  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdl-cache-session-tip">{label}</Tooltip>}
    >
      <Button
        variant={cacheOnly ? "primary" : "secondary"}
        className="sdl-cache-toggle"
        aria-pressed={cacheOnly}
        aria-label={label}
        onClick={flip}
      >
        <Icon icon={faHardDrive} />
      </Button>
    </OverlayTrigger>
  );
}

// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Cache-only at the session level.
 *
 * The toolbar switch is the page layer; the settings row is the saved default.
 * This button sits between them, the same way the released and scene pickers
 * do: it names what this browser tab uses, holds across reloads, and is gone
 * when the tab closes. Clicking it also drops the address's own `cached`
 * parameter, or the page layer would keep answering.
 */
import {
  defaultCacheOnly,
  sessionCacheOnly,
  setSessionCacheOnly,
} from "@/config/cache-preference";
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
import { usePluginSettings } from "../use-plugin-settings";

export function CachePicker(): unknown {
  const settings = usePluginSettings();
  const fallback = defaultCacheOnly(settings);
  const cacheOnly = sessionCacheOnly() ?? fallback;
  const label = t(cacheOnly ? "dp.cache.on" : "dp.cache.off");

  const flip = (): void => {
    const next = !cacheOnly;
    setSessionCacheOnly(next === fallback ? null : next);
    pageActions().setCacheOnly?.(null);
  };

  return (
    <OverlayTrigger
      overlay={<Tooltip id="sdr-cache-session-tip">{label}</Tooltip>}
    >
      <Button
        variant={cacheOnly ? "primary" : "secondary"}
        className="sdr-cache-toggle"
        aria-pressed={cacheOnly}
        aria-label={label}
        onClick={flip}
      >
        <Icon icon={faHardDrive} />
      </Button>
    </OverlayTrigger>
  );
}

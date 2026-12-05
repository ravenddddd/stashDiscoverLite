// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The downloader switch row's own connection check.
 *
 * The shared control does the work (connection-status.tsx); this file only
 * says what "configured" means for the downloader and how the answer is
 * worded. The provider is the row's `type`: qBittorrent or Transmission, each
 * with its own probe and its own armed state (`qbAutoCheck` /
 * `transmissionAutoCheck`).
 *
 * qBittorrent bans an IP after repeated failed logins, so the row starts
 * paused there; Transmission carries no such risk but uses the same
 * manual-reset shape so the switch rows read alike. The manual test now lives
 * in the settings dialog, which arms this row's check on success; a row
 * without its own test button reads an unarmed check as failed.
 */
import { downloaderCheck } from "@/api/downloader";
import { downloaderSpec } from "@/config/downloaders";
import { t } from "@/lib/i18n";
import { autoFingerprint, downloaderFingerprintParts } from "./auto-check";
import { ConnectionStatus, type ConnectionResult } from "./connection-status";
import { useAutoCheck } from "./use-auto-check";
import { React } from "@/ui/react";

export function DownloaderStatus(props: {
  /** The provider's id; an unknown one reads as no provider. */
  type: string;
  url: string;
  username: string;
  password: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
  /** qBittorrent's auth choice and key; ignored by the other providers. */
  authMode?: string;
  token?: string;
  /** Whether this surface draws the manual test button (the row does not). */
  manual?: boolean;
  /** The latest answer, so a dialog can open on the state the row shows. */
  onResult?(result: ConnectionResult): void;
}): unknown {
  const spec = downloaderSpec(props.type);
  // The auth pair only exists on qBittorrent; a surface that does not know
  // them keeps the four-value fingerprint the row used before.
  const values = downloaderFingerprintParts(
    props.type,
    props.url,
    props.username,
    props.password,
    props.authMode,
    props.token
  );
  const { armed, settle } = useAutoCheck(
    spec?.id ?? props.type,
    autoFingerprint(values)
  );
  const missingCode =
    spec?.id === "transmission" ? "transmission.missing" : "downloader.missing";

  return (
    <ConnectionStatus
      name={spec?.name ?? props.type}
      enabled={props.on}
      ready={!!spec && !!props.url.trim()}
      missingDetail={{ code: missingCode }}
      cacheKey={values.join("\n")}
      check={() =>
        downloaderCheck({
          type: props.type,
          url: props.url,
          username: props.username,
          password: props.password,
          ...(props.authMode ? { authMode: props.authMode } : {}),
          ...(props.token ? { token: props.token } : {}),
        })
      }
      labels={{
        checking: t("sdl.settings.integrations.general.check.checking"),
        ok: t("sdl.settings.integrations.general.check.ok"),
        fail: t("sdl.settings.integrations.general.check.fail"),
      }}
      auto={armed}
      manualLabel={
        props.manual === false
          ? undefined
          : t("sdl.settings.integrations.general.check.now")
      }
      pausedLabel={
        props.manual === false
          ? undefined
          : t("sdl.settings.general.check.paused")
      }
      failWhenPaused={props.manual === false}
      onResult={(result, manual) => {
        settle(result, manual);
        props.onResult?.(result);
      }}
      className="sdl-dp-downloader-state"
    />
  );
}

export { resetConnectionStatusCache as resetDownloaderStatusCache } from "./connection-status";

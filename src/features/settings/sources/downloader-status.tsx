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
 * manual-reset shape so the switch rows read alike.
 */
import { downloaderCheck } from "@/api/downloader";
import { downloaderSpec } from "@/config/downloaders";
import { t } from "@/lib/i18n";
import { autoFingerprint } from "./auto-check";
import { ConnectionStatus } from "./connection-status";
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
}): unknown {
  const spec = downloaderSpec(props.type);
  const { armed, settle } = useAutoCheck(
    spec?.id ?? props.type,
    autoFingerprint([props.type, props.url, props.username, props.password])
  );
  const missingCode =
    spec?.id === "transmission" ? "transmission.missing" : "downloader.missing";

  return (
    <ConnectionStatus
      name={spec?.name ?? props.type}
      enabled={props.on}
      ready={!!spec && !!props.url.trim()}
      missingDetail={{ code: missingCode }}
      cacheKey={[props.type, props.url, props.username, props.password].join(
        "\n"
      )}
      check={() =>
        downloaderCheck({
          type: props.type,
          url: props.url,
          username: props.username,
          password: props.password,
        })
      }
      labels={{
        checking: t("dp.settings.checkChecking"),
        ok: t("dp.settings.checkOk"),
        fail: t("dp.settings.checkFail"),
      }}
      auto={armed}
      manualLabel={t("dp.settings.checkNow")}
      pausedLabel={t("dp.settings.checkPaused")}
      onResult={settle}
      className="sdl-dp-downloader-state"
    />
  );
}

export { resetConnectionStatusCache as resetDownloaderStatusCache } from "./connection-status";

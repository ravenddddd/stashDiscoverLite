// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The downloader switch row's own connection check.
 *
 * The shared control does the work (connection-status.tsx); this file only
 * says what "configured" means for qBittorrent and how the answer is worded.
 * The check logs in with the account and password (the WebUI API across the
 * versions the docs name); an API key is not tried.
 */
import { qbittorrentCheck } from "@/api/downloader";
import { t } from "@/lib/i18n";
import { ConnectionStatus } from "./connection-status";
import { React } from "@/ui/react";

export function QbStatus(props: {
  url: string;
  username: string;
  password: string;
  type: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
}): unknown {
  return (
    <ConnectionStatus
      name="qBittorrent"
      enabled={props.on}
      ready={!!props.url.trim()}
      missingDetail={{ code: "downloader.missing" }}
      cacheKey={[props.url, props.username, props.password, props.type].join(
        "\n"
      )}
      check={() =>
        qbittorrentCheck({
          url: props.url,
          username: props.username,
          password: props.password,
          type: props.type,
        })
      }
      labels={{
        checking: t("dp.settings.checkChecking"),
        ok: t("dp.settings.checkOk"),
        fail: t("dp.settings.checkFail"),
      }}
      className="sdr-dp-downloader-state"
    />
  );
}

export { resetConnectionStatusCache as resetQbStatusCache } from "./connection-status";

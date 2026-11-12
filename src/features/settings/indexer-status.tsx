// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The indexer switch row's own connection check.
 *
 * The shared control does the work (connection-status.tsx); this file only
 * says what "configured" means for the indexer and how the answer is worded.
 * Jackett holds the only provider today; a second one would move the check
 * behind the provider's own module.
 *
 * Jackett's API-key check carries no ban risk, but the row uses the
 * downloader's manual-reset shape (`auto-check.ts`) so the two switch rows
 * read alike: automatic checks wait for a manual success, and any failure
 * pauses them again.
 */
import { jackettCheck } from "@/api/jackett";
import { t } from "@/lib/i18n";
import { autoFingerprint } from "./auto-check";
import { ConnectionStatus } from "./connection-status";
import { useAutoCheck } from "./use-auto-check";
import { React } from "@/ui/react";

export function IndexerStatus(props: {
  url: string;
  apiKey: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
}): unknown {
  const { armed, settle } = useAutoCheck(
    "jackett",
    autoFingerprint([props.url, props.apiKey])
  );

  return (
    <ConnectionStatus
      name="Jackett"
      enabled={props.on}
      ready={!!props.url.trim() && !!props.apiKey.trim()}
      missingDetail={{ code: "jackett.missing" }}
      cacheKey={`${props.url}\n${props.apiKey}`}
      check={() => jackettCheck({ url: props.url, key: props.apiKey })}
      labels={{
        checking: t("dp.settings.checkChecking"),
        ok: t("dp.settings.checkOk"),
        fail: t("dp.settings.checkFail"),
      }}
      auto={armed}
      manualLabel={t("dp.settings.checkNow")}
      pausedLabel={t("dp.settings.checkPaused")}
      onResult={settle}
      className="sdr-dp-jackett-state"
    />
  );
}

export { resetConnectionStatusCache as resetIndexerStatusCache } from "./connection-status";

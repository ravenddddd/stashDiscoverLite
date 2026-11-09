// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The Jackett switch row's own connection check.
 *
 * The shared control does the work (connection-status.tsx); this file only
 * says what "configured" means for Jackett and how the answer is worded.
 */
import { jackettCheck } from "@/api/jackett";
import { t } from "@/lib/i18n";
import { ConnectionStatus } from "./connection-status";
import { React } from "@/ui/react";

export function JackettStatus(props: {
  url: string;
  apiKey: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
}): unknown {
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
      className="sdr-dp-jackett-state"
    />
  );
}

export { resetConnectionStatusCache as resetJackettStatusCache } from "./connection-status";

// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The indexer switch row's own connection check.
 *
 * The shared control does the work (connection-status.tsx); this file only
 * says what "configured" means for the indexer and how the answer is worded.
 * The provider is the row's `type`: Jackett or Prowlarr, each with its own
 * probe and its own armed state (`jackettAutoCheck` / `prowlarrAutoCheck`).
 *
 * Neither check carries a ban risk, but the row uses the downloader's
 * manual-reset shape (`auto-check.ts`) so the switch rows read alike:
 * automatic checks wait for a manual success, and any failure pauses them
 * again.
 */
import { indexerCheck } from "@/api/indexers";
import { indexerSpec } from "@/config/indexers";
import { t } from "@/lib/i18n";
import { autoFingerprint } from "./auto-check";
import { ConnectionStatus } from "./connection-status";
import { useAutoCheck } from "./use-auto-check";
import { React } from "@/ui/react";

export function IndexerStatus(props: {
  /** The provider's id; an unknown one reads as Jackett's rules. */
  type: string;
  url: string;
  apiKey: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
}): unknown {
  const spec = indexerSpec(props.type) ?? indexerSpec("jackett")!;
  const { armed, settle } = useAutoCheck(
    spec.id,
    autoFingerprint([props.type, props.url, props.apiKey])
  );
  const missingCode =
    spec.id === "torznab"
      ? "torznab.missing"
      : spec.id === "prowlarr"
        ? "prowlarr.missing"
        : "jackett.missing";

  return (
    <ConnectionStatus
      name={spec.name}
      enabled={props.on}
      ready={!!props.url.trim() && (!spec.keyRequired || !!props.apiKey.trim())}
      missingDetail={{ code: missingCode }}
      cacheKey={`${props.type}\n${props.url}\n${props.apiKey}`}
      check={() =>
        indexerCheck({
          type: props.type,
          url: props.url,
          key: props.apiKey,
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
      className="sdl-dp-indexer-state"
    />
  );
}

export { resetConnectionStatusCache as resetIndexerStatusCache } from "./connection-status";

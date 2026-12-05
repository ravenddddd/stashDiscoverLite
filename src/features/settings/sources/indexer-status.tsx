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
 * again. The manual test now lives in the settings dialog, which arms this
 * row's check on success.
 */
import { indexerCheck } from "@/api/indexers";
import { indexerSpec } from "@/config/indexers";
import { t } from "@/lib/i18n";
import { autoFingerprint, indexerFingerprintParts } from "./auto-check";
import { ConnectionStatus, type ConnectionResult } from "./connection-status";
import { useAutoCheck } from "./use-auto-check";
import { React } from "@/ui/react";

export function IndexerStatus(props: {
  /** The provider's id; an unknown one reads as Jackett's rules. */
  type: string;
  url: string;
  apiKey: string;
  /** The integration switch, after its "configured means on" fallback. */
  on: boolean;
  /** Whether this surface draws the manual test button (the row does not). */
  manual?: boolean;
  /** The latest answer, so a dialog can open on the state the row shows. */
  onResult?(result: ConnectionResult): void;
}): unknown {
  const spec = indexerSpec(props.type) ?? indexerSpec("jackett")!;
  const { armed, settle } = useAutoCheck(
    spec.id,
    autoFingerprint(
      indexerFingerprintParts(props.type, props.url, props.apiKey)
    )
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
      className="sdl-dp-indexer-state"
    />
  );
}

export { resetConnectionStatusCache as resetIndexerStatusCache } from "./connection-status";

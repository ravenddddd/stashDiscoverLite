/**
 * The indexer identity a search's outcome belongs to.
 *
 * `indexerDown` is a fact about the provider and its configuration, not
 * about the scene or the panel that asked: two scenes on the same indexer
 * share the answer, and a settings change is a different answer. The
 * provider id and a fingerprint of the configured URL/key (with the
 * provider switch) name that identity.
 */
import { indexerSpecStrict } from "@/config/indexers";
import { settingFlag } from "@/config/plugin-settings";
import { settingEnumStrict, settingText } from "@/config/settings-registry";
import { fingerprint } from "@/lib/fingerprint";

export interface IndexerIdentity {
  provider: string;
  config: string;
}

/** The provider the panel is on: this session's switch, else the settings'. */
export function currentIndexerProvider(
  settings: Record<string, unknown>,
  switched: string | null
): string {
  return switched ?? settingEnumStrict(settings, "indexerType");
}

export function indexerIdentity(
  settings: Record<string, unknown>,
  provider: string
): IndexerIdentity {
  const spec = indexerSpecStrict(provider);
  const url = settingText(settings, spec.urlKey).trim();
  const enabled = settingFlag(
    settings?.indexerEnabled,
    Boolean(url) &&
      (!spec.keyRequired || Boolean(settingText(settings, spec.keyKey).trim()))
  );
  return {
    provider: spec.id,
    config: fingerprint([
      spec.id,
      url,
      settingText(settings, spec.keyKey).trim(),
      // A timeout or switch can cause the same "request failed" answer, so a
      // change to either is a different identity.
      settingText(settings, "indexerTimeout").trim(),
      enabled ? "on" : "off",
    ]),
  };
}

export function sameIdentity(
  left: IndexerIdentity | null,
  right: IndexerIdentity | null
): boolean {
  return (
    !!left &&
    !!right &&
    left.provider === right.provider &&
    left.config === right.config
  );
}

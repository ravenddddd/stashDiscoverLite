/**
 * The verdict every settings row's connection check shares.
 *
 * The indexer, the downloader and Whisparr probes each add their own fields
 * (versions, profiles, folders); what the row draws — the state, its words,
 * the version and the time — is the same.
 */
import type { ServerText } from "./plugin-op";

export interface ConnectionCheck {
  state: "ok" | "fail";
  /** A message object (`{code, params}`) or a third-party body, as-is. */
  detail?: ServerText;
  hint?: ServerText;
  /** The provider's version, when the probe could read one. */
  version?: string;
  checked_at?: number;
}

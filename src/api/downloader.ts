/**
 * The downloader's connection check, for the settings row.
 *
 * One login plus one version read, from the Stash host (the browser never
 * talks to qBittorrent). The account/password pair is what gets sent; the
 * WebUI API's API-key scheme is deliberately not tried.
 */
import { runPluginOp, type ServerText } from "./plugin-op";

export interface QbCheck {
  state: "ok" | "fail";
  /** A message object (`{code, params}`) or a third-party body, as-is. */
  detail?: ServerText;
  hint?: ServerText;
  checked_at?: number;
}

export function qbittorrentCheck(input: {
  url: string;
  username: string;
  password: string;
  type?: string;
  timeout?: number;
}): Promise<QbCheck> {
  return runPluginOp<QbCheck>({
    mode: "test_qbittorrent",
    url: input.url,
    username: input.username,
    password: input.password,
    type: input.type,
    timeout: input.timeout,
  });
}

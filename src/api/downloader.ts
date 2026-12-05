/**
 * The downloader's connection check, for the settings row.
 *
 * The type picks the provider's probe on the back end; the values are what
 * the row currently holds. The browser never talks to the downloader.
 */
import { runPluginOp, type ServerText } from "./plugin-op";

export interface DownloaderCheck {
  state: "ok" | "fail";
  /** A message object (`{code, params}`) or a third-party body, as-is. */
  detail?: ServerText;
  hint?: ServerText;
  /** qBittorrent's application version, when the probe could read it. */
  version?: string;
  checked_at?: number;
}

export function downloaderCheck(input: {
  type: string;
  url: string;
  username: string;
  password: string;
  authMode?: string;
  token?: string;
  timeout?: number;
}): Promise<DownloaderCheck> {
  return runPluginOp<DownloaderCheck>({
    mode: "test_downloader",
    type: input.type,
    url: input.url,
    username: input.username,
    password: input.password,
    auth_mode: input.authMode,
    token: input.token,
    timeout: input.timeout,
  });
}

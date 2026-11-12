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
  checked_at?: number;
}

export function downloaderCheck(input: {
  type: string;
  url: string;
  username: string;
  password: string;
  timeout?: number;
}): Promise<DownloaderCheck> {
  return runPluginOp<DownloaderCheck>({
    mode: "test_downloader",
    type: input.type,
    url: input.url,
    username: input.username,
    password: input.password,
    timeout: input.timeout,
  });
}

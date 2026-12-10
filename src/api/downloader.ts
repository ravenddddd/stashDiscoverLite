/**
 * The downloader's connection check, for the settings row.
 *
 * The type picks the provider's probe on the back end; the values are what
 * the row currently holds. The browser never talks to the downloader.
 */
import type { ConnectionCheck } from "./connection";
import { runPluginOp, storeOp } from "./plugin-op";

/** The downloader's answer: the shared verdict, version included. */
export type DownloaderCheck = ConnectionCheck;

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

/** The downloader's categories and default save path (qB; empty otherwise). */
interface DownloadCategories {
  categories: Array<{ name: string; savePath: string }>;
  defaultPath: string;
  /** qBittorrent's application version, when the provider reports one. */
  version?: string;
}

export async function downloaderCategories(
  provider = ""
): Promise<DownloadCategories> {
  return storeOp<DownloadCategories>("downloader.categories", { provider });
}

/**
 * Handing a magnet or a link to the reader's downloader.
 *
 * The push is the dialog's "push to downloader" action: the backend picks the
 * configured provider, writes the ledger row and answers which downloader
 * took it. A push without a scene is not tracked.
 */
import { runPluginOp } from "./plugin-op";

export interface PushDownloadInput {
  magnet?: string | null;
  link?: string | null;
  /** The scene the push is for; absent means merely downloaded. */
  endpoint?: string | null;
  sceneId?: string | null;
  title?: string | null;
  code?: string | null;
  /** The search result's indexer, for the ledger row's chip. */
  indexer?: string | null;
  /** The downloader profile to push with; empty is the saved default. */
  profileId?: string;
  downloader?: string;
}

export interface PushDownloadResult {
  /** The downloader that took it, for the toast. */
  downloader?: string;
  /** Whether a ledger row watches it. */
  tracked?: boolean;
}

export function pushDownload(
  input: PushDownloadInput
): Promise<PushDownloadResult> {
  return runPluginOp<PushDownloadResult>({
    mode: "push_download",
    magnet: input.magnet ?? "",
    link: input.link ?? "",
    endpoint: input.endpoint ?? "",
    scene_id: input.sceneId ?? "",
    title: input.title ?? "",
    code: input.code ?? "",
    indexer: input.indexer ?? "",
    profile_id: input.profileId ?? "",
    downloader: input.downloader,
  });
}

/**
 * The download path connectivity probe.
 *
 * The downloader and Stash usually run in separate containers, so one NAS
 * folder can carry different names on each side. The backend writes a marker
 * into the folders Stash sees, then asks the downloader to list its own save
 * path and looks for that name; a hit proves the two are the same directory.
 */
import { runPluginOp } from "./plugin-op";

export interface PathProbeResult {
  /** The pair is the same folder; the caller saves it as the mapping. */
  ok?: boolean;
  /** `missing`, `not_dir`, `no_write`, `not_visible`, `unreachable`, … */
  error?: string;
  detail?: string;
  provider?: string;
  /** The downloader's own default save path, as it reports it. */
  downloader_path?: string;
  /** The folder that was tested on Stash's side. */
  stash_path?: string;
  marker?: string;
  /** The library paths Stash is configured with, as it names them. */
  stashes?: string[];
  /** Whether the tested folder is inside one of them. */
  in_library?: boolean;
  /** `not_in_library`: visible, but the import would scan nothing. */
  warning?: string;
  /** False when the pair was saved without the marker (read-only Stash). */
  tested?: boolean;
}

export async function probeDownloadPath(
  stashPath: string,
  options: { skipTest?: boolean; downloaderPath?: string } = {}
): Promise<PathProbeResult> {
  return runPluginOp<PathProbeResult>({
    mode: "path_probe",
    stash_path: stashPath,
    ...(options.skipTest ? { skip_test: true } : {}),
    ...(options.downloaderPath
      ? { downloader_path: options.downloaderPath }
      : {}),
  });
}

/**
 * The scene's download row, for the push buttons' lock.
 *
 * One read on open and again after a push. A failed read is "no lock": an
 * unknown lock must not hide a push that might work.
 */
import { listDownloads, type DownloadRow, sceneKeyOf } from "@/api/downloads";
import { React } from "@/ui/react";

export function useDownloadLock(
  scene: {
    endpoint: string;
    sceneId: string;
  } | null
): { download: DownloadRow | null; reload(): void } {
  const sceneKey = scene ? sceneKeyOf(scene.endpoint, scene.sceneId) : "";
  const [download, setDownload] = React.useState<DownloadRow | null>(null);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    if (!sceneKey) {
      setDownload(null);
      return;
    }
    let live = true;
    listDownloads([sceneKey])
      .then((rows) => {
        if (live) setDownload(rows[0] ?? null);
      })
      .catch(() => {
        if (live) setDownload(null);
      });
    return () => {
      live = false;
    };
  }, [sceneKey, tick]);

  return {
    download,
    reload: () => setTick((value) => value + 1),
  };
}

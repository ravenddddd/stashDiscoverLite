/**
 * The scene's download row, for the push buttons' lock.
 *
 * One read on open and again after a push. A failed read is "no lock": an
 * unknown lock must not hide a push that might work.
 */
import {
  downloadsForScenes,
  type DownloadRow,
  sceneKeyOf,
} from "@/api/downloads";
import { React } from "@/ui/react";

export function useDownloadLock(
  scene: {
    endpoint: string;
    sceneId: string;
  } | null
): { download: DownloadRow | null; reload(): Promise<void> } {
  const sceneKey = scene ? sceneKeyOf(scene.endpoint, scene.sceneId) : "";
  const [download, setDownload] = React.useState<DownloadRow | null>(null);

  React.useEffect(() => {
    if (!sceneKey) {
      setDownload(null);
      return;
    }
    let live = true;
    downloadsForScenes([sceneKey])
      .then((rows) => {
        if (live) setDownload(rows[0] ?? null);
      })
      .catch(() => {
        if (live) setDownload(null);
      });
    return () => {
      live = false;
    };
  }, [sceneKey]);

  return {
    download,
    // The promise is the push button's hold: it stays disabled until this
    // read lands, so the row's own status is what it shows next.
    reload: () => {
      if (!sceneKey) {
        setDownload(null);
        return Promise.resolve();
      }
      return downloadsForScenes([sceneKey]).then(
        (rows) => setDownload(rows[0] ?? null),
        () => setDownload(null)
      );
    },
  };
}

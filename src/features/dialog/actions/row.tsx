/**
 * The scene dialog's action row: re-sync, search Jackett, ignore.
 *
 * Rendered by the dialog frame in its footer, so the buttons are Stash's own
 * `.btn` variants and the theme paints them. This module is the row's
 * composition and the feature's entry; each control owns its own module.
 *
 * Opening the scene on its source is the source row's stash-id pill, not a
 * button here: the same link in two places just duplicated the action.
 */
import { isOwnedScene } from "@/data/scenes";
import { React } from "@/ui/react";
import { dialogSceneRef, dialogState } from "../dialog-state";
import { useDownloadLock } from "../search/use-download-lock";
import { IgnoreButton, WantButton } from "./decision-action";
import { useLocalScenes } from "./local-scenes";
import { OpenLocalScene } from "./local-scene-action";
import { RefreshAction } from "./refresh-action";
import { SearchAction, useIndexerAvailability } from "./search-action";
import { WhisparrAction } from "./whisparr-action";

export { setSceneActionHandlers } from "./handlers";

export function SceneActions(): unknown {
  // An owned scene is a library fact: the acquisition half of the row has
  // nothing to do, and the way out is Stash's own page.
  const owned = isOwnedScene(dialogState.item);
  // One write at a time from this row: the pair shares the lock, and the
  // dialog frame remounts the row per scene, so it never leaks into another
  // scene or dialog.
  const [deciding, setDeciding] = React.useState(false);
  // An owned scene keeps the search only while it still has a download row:
  // the resources pushed from here stay reachable after the import.
  const { download } = useDownloadLock(dialogSceneRef());
  const acquirable = !owned || !!download;
  const { scenes } = useLocalScenes(owned ? dialogState.item : null);
  // Called even for owned scenes: the provider switch clears `indexerDown`
  // from here, whether or not the button ends up drawn.
  const searchable = useIndexerAvailability();

  return (
    <div className="sdl-dialog-acts">
      <RefreshAction />
      {acquirable && searchable ? <SearchAction /> : null}
      <WhisparrAction />
      {owned ? <OpenLocalScene scenes={scenes} /> : null}
      {owned ? null : (
        <>
          <WantButton pending={deciding} onPending={setDeciding} />
          <IgnoreButton pending={deciding} onPending={setDeciding} />
        </>
      )}
    </div>
  );
}

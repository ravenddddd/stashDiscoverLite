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
import { dialogState } from "../dialog-state";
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
  const { scenes } = useLocalScenes(owned ? dialogState.item : null);
  // Called even for owned scenes: the provider switch clears `indexerDown`
  // from here. An owned scene still offers the search — another release may
  // be worth looking at — but its results cannot be pushed (the panel knows
  // the scene is already in the library).
  const searchable = useIndexerAvailability();

  return (
    <div className="sdl-dialog-acts">
      <RefreshAction />
      {searchable ? <SearchAction /> : null}
      <WhisparrAction owned={owned} />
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

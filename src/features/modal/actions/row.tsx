// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The scene modal's action row: re-sync, search Jackett, ignore.
 *
 * Rendered by the modal frame in its footer, so the buttons are Stash's own
 * `.btn` variants and the theme paints them. This module is the row's
 * composition and the feature's entry; each control owns its own module.
 *
 * Opening the scene on its source is the source row's stash-id pill, not a
 * button here: the same link in two places just duplicated the action.
 */
import { isOwnedScene } from "@/data/scenes";
import { React } from "@/ui/react";
import { modalState } from "../modal-state";
import { IgnoreButton, WantButton } from "./decision-action";
import { useLocalScenes } from "./local-scenes";
import { OpenLocalScene } from "./local-scene-action";
import { RefreshAction } from "./refresh-action";
import { SearchAction, useIndexerAvailability } from "./search-action";
import { WhisparrAction } from "./whisparr-action";

export { setSceneActionHandlers } from "./handlers";
export type { SceneActionHandlers } from "./handlers";

export function SceneActions(): unknown {
  // An owned scene is a library fact: the acquisition half of the row has
  // nothing to do, and the way out is Stash's own page.
  const owned = isOwnedScene(modalState.modal);
  const { scenes } = useLocalScenes(owned ? modalState.modal : null);
  // Called even for owned scenes: the integration switch clears `indexerDown`
  // from here, whether or not the button ends up drawn.
  const searchable = useIndexerAvailability();

  return (
    <div className="sdl-modal-acts">
      <RefreshAction />
      {!owned && searchable ? <SearchAction /> : null}

      {owned ? (
        <OpenLocalScene scenes={scenes} />
      ) : (
        <>
          <WhisparrAction />
          <WantButton />
          <IgnoreButton />
        </>
      )}
    </div>
  );
}

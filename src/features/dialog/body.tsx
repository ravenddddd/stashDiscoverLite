/**
 * The dialog's body: the image carousel, the metadata block and the search
 * panel, as one React tree.
 *
 * The frame keys this by the open sequence, so a scene change remounts it in a
 * single commit — no empty DOM between scenes, and the search panel starts
 * clean for the new scene.
 */
import { isOwnedScene } from "@/data/scenes";
// The classic JSX transform compiles to React.createElement; the import is
// what puts `React` in scope, but Biome only sees it as unused.
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { dialogSceneRef, dialogState } from "./dialog-state";
import { SceneCarousel } from "./carousel/carousel";
import { DialogDetails } from "./details/block";
import { SearchPanel } from "./search/panel";
import { useDownloadLock } from "./search/use-download-lock";

export function SceneDialogBody(): unknown {
  // An owned scene has nothing left to acquire, so its search panel stays
  // out — unless a download row exists, which is what keeps the resources
  // that were pushed from here visible after the import.
  const { download } = useDownloadLock(dialogSceneRef());
  const owned = isOwnedScene(dialogState.item);
  const acquirable = !owned || !!download;
  return (
    <>
      <div className="sdl-dialog-section" style={{ padding: "0" }}>
        <SceneCarousel />
      </div>
      <div className="sdl-dialog-section">
        <DialogDetails />
      </div>
      {acquirable ? (
        <div className="sdl-dialog-section" data-sdl-search="">
          <SearchPanel />
        </div>
      ) : null}
    </>
  );
}

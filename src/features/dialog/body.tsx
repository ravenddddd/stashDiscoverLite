/**
 * The dialog's body: the image carousel, the metadata block and the search
 * panel, as one React tree.
 *
 * The frame keys this by the open sequence, so a scene change remounts it in a
 * single commit — no empty DOM between scenes, and the search panel starts
 * clean for the new scene.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { SceneCarousel } from "./carousel/carousel";
import { DialogDetails } from "./details/block";
import { SearchPanel } from "./search/panel";

export function SceneDialogBody(): unknown {
  return (
    <>
      <div className="sdl-dialog-section" style={{ padding: "0" }}>
        <SceneCarousel />
      </div>
      <div className="sdl-dialog-section">
        <DialogDetails />
      </div>
      {/* Always mounted: the action row offers the search on every scene,
        including one the library owns (its results are readable, the push is
        not). Gating this on ownership left the request pending with no panel
        to answer it. */}
      <div className="sdl-dialog-section" data-sdl-search="">
        <SearchPanel />
      </div>
    </>
  );
}

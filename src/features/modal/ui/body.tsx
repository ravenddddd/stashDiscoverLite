/**
 * The dialog's body: the image carousel, the metadata block and the search
 * panel, as one React tree.
 *
 * The frame keys this by the open sequence, so a scene change remounts it in a
 * single commit — no empty DOM between scenes, and the search panel starts
 * clean for the new scene.
 */
// The classic JSX transform compiles to React.createElement; the import is
// what puts `React` in scope, but Biome only sees it as unused.
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { SceneCarousel } from "./carousel";
import { ModalDetails } from "./details";
import { SearchPanel } from "./search-panel";

export function SceneModalBody(): unknown {
  return (
    <>
      <div className="sdl-modal-section" style={{ padding: "0" }}>
        <SceneCarousel />
      </div>
      <div className="sdl-modal-section">
        <ModalDetails />
      </div>
      <div className="sdl-modal-section" data-sdl-search="">
        <SearchPanel />
      </div>
    </>
  );
}

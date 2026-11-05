/**
 * The unit the tab moves around: one box scene, the source it came from, and
 * the images the card shows.
 *
 * The catalog path and the live-source path both produce this shape, which is
 * why it lives outside either of them.
 */
import type { BoxScene } from "../../../api/box-types";
import type { StashBox } from "../../../config/boxes";

export interface MissingSceneItem {
  box: StashBox;
  /** Brand label, e.g. "StashDB" — not the endpoint. */
  boxName: string;
  endpoint: string;
  scene: BoxScene;
  images: Array<{ url: string; type: string }>;
}

/**
 * The controller's scene-action handlers.
 *
 * Registered once at startup and read at click time, so a button, a shortcut
 * and the panel all act on the scene the dialog is showing right now. Kept
 * apart from any one control so every action module can reach it without
 * importing a sibling.
 */
export interface SceneActionHandlers {
  search(): void;
  ignore(): void;
  /** Mark the scene as wanted, or take the mark off. */
  want(): void;
  /** Whether the scene carries the wanted mark now (the button's start). */
  wanted(): boolean;
  /** Whether the scene is on the ignore list now (the button's start). */
  ignored(): boolean;
  /** Re-reads the scene from the box and updates the catalog and the dialog. */
  refresh(): Promise<void> | void;
}

let handlers: SceneActionHandlers | null = null;

export function setSceneActionHandlers(next: SceneActionHandlers): void {
  handlers = next;
}

/** The registered handlers, or null before the controller installs them. */
export function sceneActionHandlers(): SceneActionHandlers | null {
  return handlers;
}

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
  /**
   * Add the scene to the ignore list, or take it off. The promise settles
   * when the write does; the buttons stay disabled until then.
   */
  ignore(): Promise<void> | undefined;
  /**
   * Mark the scene as wanted, or take the mark off. The promise settles when
   * the write does; the buttons stay disabled until then.
   */
  want(): Promise<void> | undefined;
  /** Whether the scene carries the wanted mark now (the button's start). */
  wanted(): boolean;
  /** Whether the scene is on the ignore list now (the button's start). */
  ignored(): boolean;
  /** Re-reads the scene from the box and updates the catalog and the dialog. */
  refresh(): Promise<void> | void;
  /** Re-fetches the album only, bypassing its TTL (the corner badge). */
  refetchShots(): Promise<void> | void;
  /** Fetches shots and trailer using one caller-supplied scene link. */
  scrapeShots(link: string): Promise<void> | void;
}

let handlers: SceneActionHandlers | null = null;

export function setSceneActionHandlers(next: SceneActionHandlers): void {
  handlers = next;
}

/** The registered handlers, or null before the controller installs them. */
export function sceneActionHandlers(): SceneActionHandlers | null {
  return handlers;
}

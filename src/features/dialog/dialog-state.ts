/**
 * The scene dialog's module-level facts: what it is showing, and the scrolling
 * body its helpers share.
 *
 * The subject used to live in the tab's session state, which made the dialog
 * import the tab — half of a cycle the architecture rules name. The dialog
 * owns its own subject; what the tab keeps is its list.
 *
 * Plain mutable values, like the session state the subject came from: the
 * renderers read them from outside React and repaint through their own store,
 * and the body element is a DOM fact of the open dialog, not React state.
 */
/** The box scene the dialog opens on. */
export interface DialogScene {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  /** The scene's covers; a surface may copy them onto the item instead. */
  images?: Array<{ url?: string | null } | null> | null;
  [key: string]: unknown;
}

/** The catalog item a dialog is opened for. */
export interface DialogItem {
  endpoint?: string | null;
  scene: DialogScene;
  images?: Array<{ url?: string | null } | null> | null;
  /** The box record, needed for the performer profile lookup. */
  box?: unknown;
  /** The last `shots.fetch` verdict, carried on the catalog item. */
  shotsStatus?: string;
  [key: string]: unknown;
}

export const dialogState: {
  /** The scene whose dialog is open, or null. */
  item: unknown;
  /** Its detail, once the source has answered. */
  detail: unknown;
} = {
  item: null,
  detail: null,
};

/** The scene identity the download ledger keys by, from the open item. */
export function dialogSceneRef(): { endpoint: string; sceneId: string } | null {
  const item = dialogState.item as {
    endpoint?: unknown;
    scene?: { id?: unknown };
  } | null;
  const endpoint = String(item?.endpoint ?? "");
  const sceneId = String(item?.scene?.id ?? "");
  return endpoint && sceneId ? { endpoint, sceneId } : null;
}

/**
 * The dialog's scrolling body, while it is mounted.
 *
 * The frame and the search panel both scroll it — the frame on a scene change
 * or a swipe, the search when its results land — and neither owns its markup
 * (Stash's modal does). The component that renders it registers the element
 * here, so callers hold the element React rendered instead of looking it up
 * by class in the document.
 */
let body: HTMLElement | null = null;

export function setSceneDialogBody(element: HTMLElement | null): void {
  body = element;
}

export function sceneDialogBody(): HTMLElement | null {
  return body;
}

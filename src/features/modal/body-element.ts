/**
 * The dialog's scrolling body, while it is mounted.
 *
 * The scene dialog and the search panel both scroll it — one from the arrow
 * keys, one when results land — and neither owns its markup (Stash's modal
 * does). The component that renders it registers the element here, so the
 * two callers hold the element React rendered instead of looking it up by
 * class in the document.
 */
let body: HTMLElement | null = null;

export function setSceneModalBody(element: HTMLElement | null): void {
  body = element;
}

export function sceneModalBody(): HTMLElement | null {
  return body;
}

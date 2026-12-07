/**
 * What the scene modal is showing, if anything.
 *
 * It used to live in the tab's session state, which made the modal import the
 * tab — half of a cycle the architecture rules name. The dialog owns its own
 * subject; what the tab keeps is its list.
 *
 * A plain mutable object, like the session state it came from: the renderers
 * read it from outside React and repaint through their own store.
 */
/** The box scene the dialog opens on. */
export interface ModalScene {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  [key: string]: unknown;
}

/** The catalog item a dialog is opened for. */
export interface ModalItem {
  endpoint?: string | null;
  scene: ModalScene;
  images?: Array<{ url?: string | null } | null> | null;
  /** The box record, needed for the performer profile lookup. */
  box?: unknown;
  /** The last `shots.fetch` verdict, carried on the catalog item. */
  shotsStatus?: string;
  [key: string]: unknown;
}

export const modalState: {
  /** The scene whose dialog is open, or null. */
  modal: unknown;
  /** Its detail, once the source has answered. */
  modalDetail: unknown;
} = {
  modal: null,
  modalDetail: null,
};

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
export const modalState: {
  /** The scene whose dialog is open, or null. */
  modal: unknown;
  /** Its detail, once the source has answered. */
  modalDetail: unknown;
} = {
  modal: null,
  modalDetail: null,
};

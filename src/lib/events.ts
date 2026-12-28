/**
 * The events the plugin puts on the window.
 *
 * The names carry the `sdl:` prefix so a listener can tell this plugin's
 * events from the host's or another plugin's. They are not identity
 * constants: a sender and its listeners move together, and neither side
 * should have to import the manifest's id to name an event.
 */

/**
 * A decision landed: the dialog's action buttons re-read the row they draw
 * instead of keeping the state they were mounted with.
 */
export const DECISION_EVENT = "sdl:decision-changed";

/**
 * A scene decision changed — hidden here, undone, or restored on the
 * management page: the lists behind the dialog repaint.
 */
export const DECISION_REPAINT_EVENT = "sdl:decision-repaint";

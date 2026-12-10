/**
 * A toggle's label, from a shared verb pair and a subject.
 *
 * The label names the state the control is in, not the action the press
 * takes, so the toolbar and the settings row read the same way. `shown` is
 * the filter's on/off state; `subject` is the only per-toggle text. The two
 * pairs are the scene toggles' show/hide and the filters' include/exclude
 * (the performer buttons use the second).
 */
import { t } from "@/lib/i18n";

export function sceneToggleLabel(shown: boolean, subjectKey: string): string {
  return t(shown ? "sdl.filter.toggle.show" : "sdl.filter.toggle.hide", {
    subject: t(subjectKey),
  });
}

/** "X included" / "X excluded", for a filter that adds a class to the list. */
export function inclusionLabel(included: boolean, subjectKey: string): string {
  return t(
    included ? "sdl.filter.toggle.include" : "sdl.filter.toggle.exclude",
    { subject: t(subjectKey) }
  );
}

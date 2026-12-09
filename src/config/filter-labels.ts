/**
 * "Show X" / "Hide X" for a scene class's toggle.
 *
 * The label names the state the class is in, not the action the press takes:
 * the toolbar button and the settings row read the same way. The subject is
 * the only per-toggle text; the verb pair is shared, so a new toggle reads
 * like these two.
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

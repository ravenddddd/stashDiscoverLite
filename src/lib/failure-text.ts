/**
 * The words for a failed source call.
 *
 * Shared by the Discover page's panels and the injected tab: the tab used to
 * print the raw `error.message`, which was neither translated nor explained.
 * A missing stash-box is the one failure the page classifies itself; every
 * other rejection is the plugin backend's, whose `{code, params}` wire
 * message `pluginErrorMessage` turns into a sentence.
 */
import { t } from "@/lib/i18n";
import { pluginErrorMessage } from "./plugin-error";

/**
 * The no-stash-box notice, with Stash's own words for where to add one.
 *
 * The two labels are Stash's messages: its settings page names the section, so
 * the sentence keeps whatever the reader's Stash calls it.
 */
export function noBoxText(): string {
  return t("sdl.error.noBox", {
    settings: t("native.settings"),
    providers: t("native.config.categories.metadata_providers"),
  });
}

/**
 * Why a source call failed, in words.
 *
 * The backend's sentence is the answer; an unexpected exception keeps its own
 * text, which is what a bug report needs.
 */
export function errText(error: unknown): string {
  const failure = error as { sdlKind?: string } | null;
  if (failure?.sdlKind === "no-box") return noBoxText();
  return pluginErrorMessage(error);
}

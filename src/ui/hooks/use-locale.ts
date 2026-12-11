/**
 * The interface language, as a value React re-renders on.
 *
 * Stash re-renders its tree when its own language changes, but a language
 * chosen for the plugin alone changes neither Stash's provider nor the page's
 * own state. A surface that draws the plugin's text reads this value so the
 * change reaches it; `lib/i18n` announces both kinds of change.
 */
import { getLocale, subscribeLocale } from "@/lib/i18n";
import { React } from "@/ui/react";

export function useLocale(): string {
  return React.useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

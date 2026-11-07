/**
 * The picture Stash shows for a performer without one.
 *
 * Stash's server answers a missing performer image with
 * `internal/static/performer_sfw/performer.svg` (Font Awesome's user icon;
 * see the licence comment inside the file). The plugin copied that file to
 * `assets/performer.svg`, because a stash-box performer has no local id and
 * so `/performer/<id>/image?default=true` does not exist for it.
 */
import { PLUGIN_ID } from "@/constants";
import { appUrl } from "@/lib/url";

export function defaultPerformerImage(): string {
  return appUrl(`/plugin/${PLUGIN_ID}/assets/performer.svg`);
}

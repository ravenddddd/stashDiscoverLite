/**
 * The picture Stash shows for a studio without a logo.
 *
 * Stash's server answers a missing studio image with
 * `internal/static/studio/studio.svg` (Font Awesome's video icon; see the
 * licence comment inside the file). The plugin copied that file to
 * `assets/studio.svg`, because a stash-box studio has no local id and so
 * `/studio/<id>/image?default=true` does not exist for it.
 */
import { PLUGIN_ID } from "@/constants";
import { appUrl } from "@/lib/url";

export function defaultStudioImage(): string {
  return appUrl(`/plugin/${PLUGIN_ID}/assets/studio.svg`);
}

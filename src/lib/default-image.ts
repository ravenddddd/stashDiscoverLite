/**
 * The picture Stash shows for an entity that has none.
 *
 * Stash's server answers a missing image with one of its own SVGs —
 * `internal/static/{performer,studio,tag}/<kind>.svg` (Font Awesome icons; the
 * licence comment travels inside each file). The plugin copies them into
 * `assets/`, because an entity that only exists on a stash-box has no local id
 * and so `/performer/<id>/image?default=true` and its siblings do not exist for
 * it.
 */
import { PLUGIN_ID } from "@/constants";
import { appUrl } from "@/lib/url";

export type DefaultImageKind = "performer" | "studio" | "tag";

export function defaultEntityImage(kind: DefaultImageKind): string {
  return appUrl(`/plugin/${PLUGIN_ID}/assets/${kind}.svg`);
}

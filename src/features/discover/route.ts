/**
 * Whether an address is the Discover page or one of its views.
 *
 * The deployment may carry a base path (`/stash/plugins/...`), so this looks
 * for the page's own segment rather than assuming the path starts with it. A
 * sibling whose name merely begins the same way is not the page.
 */
import { DISCOVER_PATH } from "@/constants";

export function isDiscoverPath(pathname: string): boolean {
  const path = String(pathname || "");
  const at = path.indexOf(DISCOVER_PATH);
  if (at < 0) return false;
  const rest = path.slice(at + DISCOVER_PATH.length);
  return rest === "" || rest.startsWith("/");
}

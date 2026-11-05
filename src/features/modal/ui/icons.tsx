/**
 * The small glyphs the modal's buttons carry.
 *
 * These are Font Awesome's, through the namespace Stash exposes on
 * `window.PluginApi` — the same icons the native UI draws with. Keeping the
 * component names means the call sites do not know which glyph is used; the
 * CSS sizes the `<svg>` exactly as it sized the inline ones.
 *
 * Older Stash releases ship older Font Awesome versions, so each definition
 * lists the modern name and its predecessor; see `src/native/stash.ts`.
 */
import {
  Icon,
  faArrowUpRightFromSquare,
  faBan,
  faImage,
  faMagnifyingGlass,
} from "@/native/stash";
// The classic JSX transform compiles to React.createElement; the import is
// what puts `React` in scope, but Biome only sees it as unused.
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";

export function SearchIcon(): unknown {
  return <Icon icon={faMagnifyingGlass} />;
}

export function ExternalLinkIcon(): unknown {
  return <Icon icon={faArrowUpRightFromSquare} />;
}

/** The ignore mark: a solid circle with a slash. */
export function BanIcon(): unknown {
  return <Icon icon={faBan} />;
}

export function ShotIcon(): unknown {
  return <Icon icon={faImage} />;
}

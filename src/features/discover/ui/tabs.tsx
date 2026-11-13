/**
 * The page's tab rows, on react-bootstrap's `Nav`.
 *
 * `Nav variant="tabs"` renders the same `<nav class="nav nav-tabs"
 * role="tablist">` Stash's own detail pages use, with one `.nav-item` per
 * `Nav.Item` and one `.nav-link` anchor per `Nav.Link`; `activeKey` and
 * `onSelect` give the row its selection behaviour. Stash's detail pages build
 * their rows exactly this way (Tab.Container + Nav + Nav.Item + Nav.Link).
 *
 * `sdl-dp-tab` stays on the link as the stable hook for the stylesheet and the
 * tests; the native classes carry the look.
 */
import { Icon, Nav, NavItem, NavLink } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";

export interface TabEntry {
  /** The view id; it also becomes `data-view` on the link. */
  id: string;
  label: string;
  /** A nav glyph drawn before the label (the page's own tab row). */
  icon?: unknown;
  /** A tooltip, for a tab whose label cannot carry the whole story. */
  title?: string;
}

export function Tabs(props: {
  entries: TabEntry[];
  active: string;
  onSelect: (id: string) => void;
  /** `tabs` (panels, the default) or `pills` (a compact filter row). */
  variant?: "tabs" | "pills";
  className?: string;
}): unknown {
  return (
    <Nav
      variant={props.variant || "tabs"}
      className={props.className}
      role="tablist"
      activeKey={props.active}
      onSelect={(key: unknown) => props.onSelect(String(key))}
    >
      {props.entries.map((entry) => (
        <NavItem key={entry.id}>
          <Tip key={entry.id} label={entry.title ?? entry.label}>
            <NavLink
              className="sdl-dp-tab"
              eventKey={entry.id}
              data-view={entry.id}
            >
              {entry.icon ? <Icon icon={entry.icon} /> : null}
              <span>{entry.label}</span>
            </NavLink>
          </Tip>
        </NavItem>
      ))}
    </Nav>
  );
}

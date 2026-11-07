/**
 * The page's tab rows, on Stash's native nav markup.
 *
 * Stash renders a tab row as react-bootstrap's `Tabs`, which comes out as
 * `<nav class="nav nav-tabs" role="tablist">` with one
 * `<a class="nav-item nav-link">` (plus `active` and `aria-selected`) per tab.
 * The plugin's own injected tab builds the same markup by hand; this does too,
 * for two reasons: the row is the only thing we need from `Tabs` (no panes),
 * and hand-built markup keeps the unit tests honest — the Bootstrap namespace
 * is absent in jsdom, so a `Nav` from there would render nothing there.
 *
 * `sdr-dp-tab` stays as the stable hook for the stylesheet and the tests; the
 * native classes carry the look.
 */
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";

export interface TabEntry {
  /** The view id; it also becomes `data-view` on the link. */
  id: string;
  label: string;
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
  const select = (id: string) => {
    if (id !== props.active) props.onSelect(id);
  };
  return (
    <nav
      className={`nav nav-${props.variant || "tabs"}${
        props.className ? ` ${props.className}` : ""
      }`}
      role="tablist"
    >
      {props.entries.map((entry) => {
        const on = entry.id === props.active;
        return (
          <a
            key={entry.id}
            className={`sdr-dp-tab nav-item nav-link${on ? " active" : ""}`}
            role="tab"
            href="#"
            aria-selected={on}
            data-view={entry.id}
            title={entry.title}
            onClick={(event: Event) => {
              event.preventDefault();
              select(entry.id);
            }}
            onKeyDown={(event: KeyboardEvent) => {
              // SafeAnchor turns Space into a click; anchors only handle Enter.
              if (event.key === " ") {
                event.preventDefault();
                select(entry.id);
              }
            }}
          >
            {entry.label}
          </a>
        );
      })}
    </nav>
  );
}

/**
 * The page's tab rows, on react-bootstrap's `Nav`.
 *
 * `Nav variant="tabs"` renders the same `nav nav-tabs` row Stash's own detail
 * pages use, one `.nav-item` per tab and one `.nav-link` anchor inside it.
 * The anchor carries a real `href` when the caller can name the address, so a
 * middle click, Ctrl+click or "open in new tab" lands on the right view; a
 * plain click is prevented and handed to `onSelect`, which keeps the page
 * from reloading.
 *
 * `sdl-dp-tab` stays on the link as the stable hook for the stylesheet and the
 * tests; the native classes carry the look.
 */
import { Icon, Nav, NavItem } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

export interface TabEntry {
  /** The view id; it also becomes `data-view` on the link. */
  id: string;
  label: string;
  /** A nav glyph drawn before the label (the page's own tab row). */
  icon?: unknown;
}

export function Tabs(props: {
  entries: TabEntry[];
  active: string;
  onSelect: (id: string) => void;
  /** `tabs` (panels, the default) or `pills` (a compact filter row). */
  variant?: "tabs" | "pills";
  className?: string;
  /**
   * The address a tab opens at. With it the link is a real anchor, so a
   * middle click or "open in a new tab" lands on that view; without it the
   * tab stays a control.
   */
  hrefFor?: (id: string) => string;
}): unknown {
  return (
    <Nav
      variant={props.variant || "tabs"}
      className={props.className}
      role="tablist"
    >
      {props.entries.map((entry) => (
        <NavItem key={entry.id}>
          <a
            className={
              "nav-link sdl-dp-tab" +
              (entry.id === props.active ? " active" : "")
            }
            role="tab"
            aria-selected={entry.id === props.active}
            data-view={entry.id}
            href={props.hrefFor?.(entry.id) || undefined}
            onClick={(event: Event) => {
              const click = event as unknown as {
                button?: number;
                metaKey?: boolean;
                ctrlKey?: boolean;
                shiftKey?: boolean;
                altKey?: boolean;
                preventDefault(): void;
              };
              const plain =
                (click.button ?? 0) === 0 &&
                !click.metaKey &&
                !click.ctrlKey &&
                !click.shiftKey &&
                !click.altKey;
              // A modified click is the browser's: let the href do its job.
              if (!plain) return;
              click.preventDefault();
              props.onSelect(entry.id);
            }}
          >
            {entry.icon ? <Icon icon={entry.icon} /> : null}
            <span>{entry.label}</span>
          </a>
        </NavItem>
      ))}
    </Nav>
  );
}

// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/Sidebar.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; props are typed plainly (the plugin's
 * React shim has no `FC`). The section open state is each section's own
 * `useState` instead of a context plus router history: the plugin root has no
 * router state to write, and every section stays mounted across a filter
 * change, so the memory is the same. `useSidebarState` remembers the pane's
 * open state in the plugin's own storage, per view.
 */
import { Button, faSliders, Icon, React } from "./stash";
import { CollapseButton } from "./CollapseButton";

// this needs to correspond to the CSS media query that overlaps the sidebar over content
const fixedSidebarMediaQuery = "only screen and (max-width: 767px)";

const STORAGE_KEY = "SDL:sidebarOpen";

function matches(query: string): boolean {
  try {
    return (
      typeof window !== "undefined" && !!window.matchMedia?.(query).matches
    );
  } catch {
    return false;
  }
}

export function Sidebar(props: {
  hide?: boolean;
  onHide?: () => void;
  children?: unknown;
}): unknown {
  const ref = React.useRef<HTMLDivElement | null>(null);

  // On a phone the pane floats over the list, and a tap beside it closes it.
  React.useEffect(() => {
    if (!props.hide || !props.onHide || !matches(fixedSidebarMediaQuery)) {
      return;
    }
    function onPointerDown(event: MouseEvent): void {
      const target = event.target as Node | null;
      if (!ref.current || !target || ref.current.contains(target)) return;
      // The toolbar's own toggle opens and closes the pane; it handles itself.
      const element = target as Element;
      if (element.closest?.(".ignore-sidebar-outside-click")) return;
      props.onHide?.();
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [props.hide, props.onHide]);

  return (
    <div ref={ref} className="sidebar sdl-filter-sidebar">
      {props.children}
    </div>
  );
}

// SidebarPane is a container for a Sidebar and content.
// It is expected that the children will be two elements:
// a Sidebar and a content element.
export function SidebarPane(props: {
  hideSidebar?: boolean;
  children?: unknown;
}): unknown {
  const className = props.hideSidebar
    ? "sidebar-pane sdl-filter-pane hide-sidebar"
    : "sidebar-pane sdl-filter-pane";
  return <div className={className}>{props.children}</div>;
}

export function SidebarToggleButton(props: { onClick: () => void }): unknown {
  return (
    <div className="sidebar-toggle-button-container">
      <Button
        className="sidebar-toggle-button ignore-sidebar-outside-click minimal"
        variant="secondary"
        onClick={props.onClick}
      >
        <Icon icon={faSliders} />
      </Button>
    </div>
  );
}

export function SidebarPaneContent(props: {
  onSidebarToggle: () => void;
  children?: unknown;
}): unknown {
  return (
    <div className="sidebar-pane-content sdl-filter-pane-content">
      <SidebarToggleButton onClick={props.onSidebarToggle} />
      {props.children}
    </div>
  );
}

export interface ISidebarSectionProps {
  text: unknown;
  className?: string;
  outsideCollapse?: unknown;
  onOpen?: () => void;
  defaultOpen?: boolean;
  /**
   * Remembers this section's open state across reloads. Stash keeps the same
   * thing per view; without it a refresh collapses every section, which looks
   * like "the candidates disappeared" next to a selected chip that survives.
   */
  sectionID?: string;
  children?: unknown;
}

const SECTION_KEY = "SDL:filterSection:";

export function SidebarSection(props: ISidebarSectionProps): unknown {
  const [open, setOpen] = React.useState<boolean>(() => {
    if (props.defaultOpen !== undefined) return props.defaultOpen;
    if (!props.sectionID) return false;
    try {
      return localStorage.getItem(SECTION_KEY + props.sectionID) === "1";
    } catch {
      return false;
    }
  });

  const setOpenPersisted = (next: boolean): void => {
    setOpen(next);
    if (!props.sectionID) return;
    try {
      localStorage.setItem(SECTION_KEY + props.sectionID, next ? "1" : "0");
    } catch {
      // A blocked storage only costs the memory.
    }
  };

  React.useEffect(() => {
    if (open) props.onOpen?.();
  }, [open, props.onOpen]);

  return (
    <CollapseButton
      className={`sidebar-section ${props.className ?? ""}`}
      collapseProps={{ mountOnEnter: true, unmountOnExit: true }}
      text={props.text}
      outsideCollapse={props.outsideCollapse}
      onOpenChanged={setOpenPersisted}
      open={open}
    >
      {props.children}
    </CollapseButton>
  );
}

/** the sidebar is shown by default unless the viewport is a phone's */
export function defaultShowSidebar(): boolean {
  return !matches(fixedSidebarMediaQuery);
}

/**
 * The pane's open state, remembered per view.
 *
 * A phone starts with it closed (it would cover the list); any other viewport
 * opens it, and the reader's last choice wins from then on. The key is the
 * view, so the film list and a performer page remember their own.
 */
export function useSidebarState(view?: string): {
  showSidebar: boolean;
  setShowSidebar: (show: boolean | ((previous: boolean) => boolean)) => void;
} {
  const key = view ? `${STORAGE_KEY}:${view}` : STORAGE_KEY;
  const [showSidebar, setShowSidebarState] = React.useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored === "1") return true;
      if (stored === "0") return false;
    } catch {
      // A blocked storage only costs the remembered choice.
    }
    return defaultShowSidebar();
  });

  const setShowSidebar = React.useCallback(
    (show: boolean | ((previous: boolean) => boolean)) => {
      setShowSidebarState((previous) => {
        const next = typeof show === "function" ? show(previous) : show;
        try {
          localStorage.setItem(key, next ? "1" : "0");
        } catch {
          // As above: the pane still opens, it is just not remembered.
        }
        return next;
      });
    },
    [key]
  );

  return { showSidebar, setShowSidebar };
}

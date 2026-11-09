/**
 * The smallest `PluginApi` a jsdom test needs.
 *
 * Modules that import Stash's components call `React.forwardRef` at import
 * time, and `src/native/*` reads Stash's React through the lazy proxy. In a
 * real page Stash assigns `window.PluginApi`; in a unit test nothing does, so
 * the import would throw before the test body runs.
 *
 * React itself is a dev dependency used only here: the plugin still renders
 * with Stash's copy at runtime. `ReactDOMClient` is deliberately not set —
 * mounts bail out without it, so the DOM-building tests stay inert. A test that
 * renders a component opts in by assigning it.
 *
 * The Bootstrap namespace below is react-bootstrap's shape narrowed to the
 * components the plugin's own trees render, with the class names the real
 * component produces (Button -> `.btn.btn-<variant>`, Badge -> `.badge`,
 * Form.Control -> `.form-control`, ...). Assertions stay about our markup;
 * the real component output is covered by the E2E suite.
 */
// React is a test-only dependency and is deliberately untyped: the plugin's
// source types against Stash's lazy proxy (`src/ui/react.ts`), not npm's React,
// and pulling @types/react in would replace the JSX namespace for every file.
// @ts-expect-error -- no type declarations for this module on purpose
import * as React from "react";

type AnyProps = Record<string, unknown>;

function cx(...values: unknown[]): string {
  return values.filter((value) => typeof value === "string" && value).join(" ");
}

function withPrefix(tag: string, fixed: string) {
  return (props: AnyProps): unknown =>
    React.createElement(
      tag,
      { ...props, className: cx(fixed, props.className as string) },
      props.children
    );
}

function StubButton(props: AnyProps): unknown {
  const {
    variant = "primary",
    size,
    active,
    block,
    className,
    children,
    href,
    type,
    ...rest
  } = props;
  const classes = cx(
    "btn",
    `btn-${String(variant)}`,
    size && `btn-${String(size)}`,
    block && "btn-block",
    active && "active",
    className as string
  );
  if (href) {
    return React.createElement(
      "a",
      { ...rest, href, className: classes },
      children
    );
  }
  return React.createElement(
    "button",
    { ...rest, type: (type as string) ?? "button", className: classes },
    children
  );
}

function StubBadge(props: AnyProps): unknown {
  const { variant, pill, className, children, ...rest } = props;
  return React.createElement(
    "span",
    {
      ...rest,
      className: cx(
        "badge",
        variant && `badge-${String(variant)}`,
        pill && "badge-pill",
        className as string
      ),
    },
    children
  );
}

function StubAlert(props: AnyProps): unknown {
  const { variant = "primary", className, children, ...rest } = props;
  return React.createElement(
    "div",
    {
      ...rest,
      className: cx("alert", `alert-${String(variant)}`, className as string),
    },
    children
  );
}

const StubCard = React.forwardRef((props: AnyProps, ref: unknown): unknown =>
  React.createElement(
    "div",
    { ...props, ref, className: cx("card", props.className as string) },
    props.children
  )
);

const StubFormControl = React.forwardRef(
  (props: AnyProps, ref: unknown): unknown => {
    const { as, className, type, ...rest } = props;
    const Component = (as as string) ?? "input";
    return React.createElement(Component, {
      ...rest,
      ref,
      type: Component === "input" ? (type ?? "text") : undefined,
      className: cx("form-control", className as string),
    });
  }
);

function StubFormCheck(props: AnyProps): unknown {
  const {
    type = "checkbox",
    id,
    checked,
    disabled,
    onChange,
    className,
    label,
    ...rest
  } = props;
  return React.createElement(
    "div",
    { className: cx("form-check", className as string) },
    React.createElement("input", {
      ...rest,
      type,
      id,
      checked,
      disabled,
      onChange,
      className: "form-check-input",
    }),
    label == null
      ? null
      : React.createElement(
          "label",
          { className: "form-check-label", htmlFor: id },
          label
        )
  );
}

const NavContext = React.createContext<{
  activeKey?: unknown;
  onSelect?: (key: unknown) => void;
} | null>(null);

function StubNav(props: AnyProps): unknown {
  const { variant, className, activeKey, onSelect, children, ...rest } = props;
  return React.createElement(
    NavContext.Provider,
    { value: { activeKey, onSelect: onSelect as (key: unknown) => void } },
    React.createElement(
      "div",
      {
        ...rest,
        className: cx(
          "nav",
          variant && `nav-${String(variant)}`,
          className as string
        ),
      },
      children
    )
  );
}

function StubNavItem(props: AnyProps): unknown {
  return React.createElement(
    "div",
    { className: cx("nav-item", props.className as string) },
    props.children
  );
}

function StubNavLink(props: AnyProps): unknown {
  const context = React.useContext(NavContext);
  const { eventKey, className, children, onClick, ...rest } = props;
  const active = context?.activeKey === eventKey;
  return React.createElement(
    "a",
    {
      ...rest,
      href: "#",
      role: "tab",
      "aria-selected": active,
      className: cx("nav-link", active && "active", className as string),
      onClick: (event: { preventDefault(): void }) => {
        event.preventDefault();
        (onClick as ((event: unknown) => void) | undefined)?.(event);
        context?.onSelect?.(eventKey);
      },
    },
    children
  );
}

const StubNavComponent = Object.assign(StubNav, {
  Item: StubNavItem,
  Link: StubNavLink,
});

const StubForm = {
  Control: StubFormControl,
  Check: StubFormCheck,
  Switch: StubFormCheck,
};

type StubWindow = Window & {
  PluginApi?: {
    React?: unknown;
    ReactDOMClient?: unknown;
    libraries?: Record<string, unknown>;
  };
};

const target = typeof window === "undefined" ? null : (window as StubWindow);
if (target && !target.PluginApi) {
  target.PluginApi = { React };
  target.PluginApi.libraries = {
    Bootstrap: {
      Alert: Object.assign(StubAlert, { Heading: withPrefix("div", "") }),
      Badge: StubBadge,
      Button: StubButton,
      ButtonGroup: withPrefix("div", "btn-group"),
      ButtonToolbar: withPrefix("div", "btn-toolbar"),
      Card: StubCard,
      Form: StubForm,
      Nav: StubNavComponent,
      // A tooltip trigger is its child: the overlay never shows in jsdom, and
      // the child is the button the assertions are about.
      OverlayTrigger: (props: { children?: unknown }) =>
        React.createElement(React.Fragment, null, props.children),
      ProgressBar: (props: AnyProps) =>
        React.createElement(
          "div",
          {
            className: cx("progress", props.className as string),
            role: "progressbar",
            "aria-valuenow": props.now,
          },
          React.createElement("div", {
            className: "progress-bar",
            style: { width: `${Number(props.now) || 0}%` },
          })
        ),
      Spinner: withPrefix("span", "spinner-border"),
      Table: (props: AnyProps) =>
        React.createElement(
          "table",
          {
            ...props,
            className: cx(
              "table",
              props.striped && "table-striped",
              props.className as string
            ),
          },
          props.children
        ),
      // The two react-bootstrap pieces the performer page renders. Tabs picks
      // the pane the active key names, as the real one does with
      // `mountOnEnter`; Tab yields its content. The assertions are about the
      // content, not the tab chrome.
      Tabs: (props: {
        activeKey?: string;
        defaultActiveKey?: string;
        children?: unknown;
      }) => {
        const panes = React.Children.toArray(props.children) as Array<{
          props?: { eventKey?: string; children?: unknown };
        }>;
        const key = props.activeKey ?? props.defaultActiveKey;
        const active =
          panes.find((pane) => pane?.props?.eventKey === key) ?? panes[0];
        return React.createElement(
          React.Fragment,
          null,
          active?.props?.children ?? null
        );
      },
      Tab: (props: { children?: unknown }) =>
        React.createElement(React.Fragment, null, props.children),
    },
  };
}

// jsdom has no matchMedia; several Stash components branch on it at render.
const mediaTarget = target as unknown as {
  matchMedia?: (query: string) => unknown;
};
if (target && !mediaTarget.matchMedia) {
  mediaTarget.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  });
}

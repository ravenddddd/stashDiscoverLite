/**
 * The react-bootstrap namespace a jsdom test renders against.
 *
 * The plugin's components come from Stash (`src/native/*` reads
 * `PluginApi.libraries.Bootstrap` through a lazy proxy), so a test that
 * renders a tree needs a namespace. `tests/setup-dom.ts` installs this one
 * before every test file; a test that replaces `window.PluginApi` — to add
 * `ReactDOMClient`, say — calls `installNativeStubs()` afterwards instead of
 * hand-rolling its own Button/Card/Form. A test that asserts an overlay's text
 * also calls `tests/unit/helpers/overlay-stubs`, which layers that on top.
 *
 * The stubs are react-bootstrap's shape narrowed to what the plugin renders,
 * with the class names the real components produce (`Button` ->
 * `.btn.btn-<variant>`, `Badge` -> `.badge`, `Form.Control` ->
 * `.form-control`, ...). Assertions stay about our markup; the real
 * components' output is checked by hand on an instance.
 */
// React is a test-only dependency, deliberately untyped: the plugin's source
// types against Stash's lazy proxy (`src/ui/react.ts`), not npm's React, and
// pulling @types/react in would replace the JSX namespace for every file.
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

function StubDropdown(props: AnyProps): unknown {
  return React.createElement(
    "div",
    { className: cx("dropdown", props.className as string) },
    props.children
  );
}
StubDropdown.Toggle = (props: AnyProps): unknown =>
  React.createElement(
    "button",
    {
      type: "button",
      disabled: props.disabled,
      title: props.title,
      className: cx(
        "dropdown-toggle btn btn-secondary",
        props.className as string
      ),
    },
    props.children
  );
StubDropdown.Menu = withPrefix("div", "dropdown-menu");
StubDropdown.Item = (props: AnyProps): unknown =>
  React.createElement(
    "a",
    {
      href: "#",
      role: "button",
      className: cx("dropdown-item", props.className as string),
      onClick: (event: unknown) => {
        if (typeof props.onClick === "function") props.onClick(event);
        if (typeof props.onSelect === "function") {
          (props.onSelect as (key: unknown) => void)(props.eventKey);
        }
      },
    },
    props.children
  );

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

/**
 * react-bootstrap's `Modal` and its statics.
 *
 * Rendered in place (no portal): jsdom has no stacking to reproduce, and the
 * assertions are about the dialog's content. `show` false renders nothing,
 * as the real component does without its transition.
 */
function StubModal(props: AnyProps): unknown {
  const {
    show = true,
    onHide,
    className,
    dialogClassName,
    size,
    centered,
    keyboard,
    children,
    ...rest
  } = props;
  if (!show) return null;
  return React.createElement(
    "div",
    { ...rest, className: cx("modal", "show", className as string) },
    React.createElement(
      "div",
      {
        className: cx(
          "modal-dialog",
          size && `modal-${String(size)}`,
          dialogClassName as string
        ),
      },
      React.createElement("div", { className: "modal-content" }, children)
    )
  );
}

const StubModalComponent = Object.assign(StubModal, {
  Header: withPrefix("div", "modal-header"),
  Body: withPrefix("div", "modal-body"),
  Footer: withPrefix("div", "modal-footer"),
  Title: withPrefix("div", "modal-title"),
});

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

// Bootstrap's InputGroup is a component with the two group slots on it; the
// date field renders it directly, so an object without a callable body is not
// enough.
const StubInputGroup = Object.assign(withPrefix("div", "input-group"), {
  Append: withPrefix("div", "input-group-append"),
  Prepend: withPrefix("div", "input-group-prepend"),
});

/** The namespace, built fresh: a test may replace one entry and keep the rest. */
export function nativeBootstrapStubs(): Record<string, unknown> {
  return {
    Alert: Object.assign(StubAlert, { Heading: withPrefix("div", "") }),
    Badge: StubBadge,
    Button: StubButton,
    ButtonGroup: withPrefix("div", "btn-group"),
    ButtonToolbar: withPrefix("div", "btn-toolbar"),
    Card: StubCard,
    // The host's Collapse animates; jsdom has no transition. Render the
    // children when open, so a folded section's rows can be asserted.
    Collapse: (props: { in?: boolean; children?: unknown }) =>
      props.in ? React.createElement("div", null, props.children) : null,
    Dropdown: StubDropdown,
    Form: StubForm,
    InputGroup: StubInputGroup,
    Modal: StubModalComponent,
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
  };
}

type StubWindow = Window & {
  PluginApi?: {
    React?: unknown;
    libraries?: Record<string, unknown>;
  };
};

/**
 * Puts the namespace on `window.PluginApi`, keeping anything else already
 * there (`React`, `ReactDOMClient`, another library). Safe to call twice.
 */
export function installNativeStubs(): void {
  if (typeof window === "undefined") return;
  const target = window as StubWindow;
  const api = target.PluginApi ?? {};
  api.React = api.React ?? React;
  api.libraries = {
    ...(api.libraries ?? {}),
    Bootstrap: nativeBootstrapStubs(),
  };
  target.PluginApi = api;
}

/**
 * The Font Awesome namespaces a rendering test asserts on.
 *
 * `Icon` reads the glyph from `FontAwesomeSolid` and draws it with
 * `ReactFontAwesome.FontAwesomeIcon`; the stub turns the latter into an
 * `<svg data-icon="…">` carrying the caller's class. A test names only the
 * glyphs its tree draws.
 */
export function installFontAwesome(
  definitions: Record<string, unknown> = {}
): void {
  if (typeof window === "undefined") return;
  const target = window as StubWindow;
  const api = target.PluginApi ?? {};
  const libraries = api.libraries ?? {};
  api.libraries = {
    ...libraries,
    FontAwesomeSolid: {
      ...(libraries.FontAwesomeSolid as Record<string, unknown> | undefined),
      ...definitions,
    },
    ReactFontAwesome: {
      FontAwesomeIcon: (props: {
        icon?: { iconName?: string };
        className?: string;
      }) =>
        React.createElement("svg", {
          className: props.className,
          "data-icon": String(props.icon?.iconName ?? ""),
        }),
    },
  };
  target.PluginApi = api;
}

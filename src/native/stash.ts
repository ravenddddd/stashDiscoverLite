/**
 * The bridge copied Stash components import instead of Stash's internals.
 *
 * Copied files change only their import lines. Everything is lazy, because the
 * plugin script can run before `PluginApi` is assigned.
 */
import { tn } from "../lib/i18n";
import { React } from "../ui/react";

interface Libraries {
  Bootstrap?: Record<string, unknown>;
  Mousetrap?: {
    bind(keys: string, handler: (event: KeyboardEvent) => void): void;
    /** The handler narrows the unbind to that callback, not the whole key. */
    unbind(keys: string, handler?: (event: KeyboardEvent) => void): void;
  };
  FontAwesomeSolid?: Record<string, unknown>;
  FontAwesomeRegular?: Record<string, unknown>;
  ReactFontAwesome?: { FontAwesomeIcon?: unknown };
  /** Stash's own react-intl module. */
  Intl?: Record<string, unknown>;
  /** Stash's react-router-dom namespace. */
  ReactRouterDOM?: Record<string, unknown>;
  /** Stash's Apollo namespace, for the bulk link. */
  Apollo?: Record<string, unknown>;
  /** react-select, which Stash's own dropdowns in the bulk dialogs are drawn with. */
  ReactSelect?: Record<string, unknown>;
  /** Stash's slick carousel (`@ant-design/react-slick`), the front page's rows. */
  ReactSlick?: Record<string, unknown>;
}

interface PluginApiLike {
  libraries?: Libraries;
  utils?: Record<string, unknown>;
  /** The components Stash has opened to `patch`, by their patch name. */
  components?: Record<string, unknown>;
  patch?: PatchApiLike;
}

/**
 * Stash's component-patch API: a plugin wraps a component Stash registered with
 * `PatchComponent` and is handed its props and result. The hook into
 * `utils.StashService.getClient().link` is the same idea one layer down, for
 * the mutations a plugin cannot add fields to.
 */
export interface PatchApiLike {
  before(name: string, fn: (...args: unknown[]) => unknown): void;
  after(name: string, fn: (...args: unknown[]) => unknown): void;
  instead(name: string, fn: (...args: unknown[]) => unknown): void;
}

function pluginApi(): PluginApiLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: PluginApiLike }).PluginApi;
}

function libraries(): Libraries | undefined {
  return pluginApi()?.libraries;
}

/**
 * Stash's slick carousel, the component the native front page draws its
 * recommendation rows with. Lazy like everything here: a Stash that predates
 * the library draws nothing rather than failing.
 */
/** The carousel component, or null on a Stash that does not expose it. */
export function slickSlider():
  | ((props: Record<string, unknown>) => unknown)
  | null {
  const Slider = libraries()?.ReactSlick?.default;
  return typeof Slider === "function"
    ? (Slider as (props: Record<string, unknown>) => unknown)
    : null;
}

export function SlickSlider(props: Record<string, unknown>): unknown {
  const Slider = slickSlider();
  if (!Slider) return null;
  return React.createElement(Slider, props);
}

/** The patch API, or undefined on a Stash that does not offer it. */
export function patchApi(): PatchApiLike | undefined {
  return pluginApi()?.patch;
}

/**
 * The components Stash has registered for patching, by name.
 *
 * A `after` patch on a name nobody registered simply never fires, so a plugin
 * that depends on one checks it is there first and can say why it is not.
 */
export function patchedComponents(): Record<string, unknown> | undefined {
  return pluginApi()?.components;
}

/** A router history: the location it is at, and the way to put a new one there. */
export interface HistoryLike {
  location: {
    pathname?: string;
    search?: string;
    state?: Record<string, unknown>;
  };
  replace(next: {
    pathname?: string;
    search?: string;
    state?: Record<string, unknown>;
  }): void;
}

/**
 * Stash's router history.
 *
 * A hook, and only ever called from a component inside Stash's router. The
 * namespace is `react-router-dom` as Stash loaded it (v5, so `useHistory`).
 */
export function useStashHistory(): HistoryLike | null {
  const hook = libraries()?.ReactRouterDOM?.useHistory as
    | (() => HistoryLike)
    | undefined;
  return hook ? hook() : null;
}

/**
 * react-select, as Stash ships it.
 *
 * The bulk edit dialog's own fields are drawn with it, and a plain `<select>`
 * beside them reads as something bolted on: different height, no clear
 * indicator, no icon in the value. This is the same component Stash uses, so
 * the row has the same look and behaviour without copying any of its CSS.
 */
export function reactSelect():
  | ((props: Record<string, unknown>) => unknown)
  | null {
  const namespace = libraries()?.ReactSelect;
  const component = namespace?.default ?? namespace?.Select ?? null;
  if (!component) return null;
  // react-select's export is a `forwardRef` object, not a plain function: the
  // callable check would reject the one thing Stash actually ships.
  return typeof component === "function" || typeof component === "object"
    ? (component as (props: Record<string, unknown>) => unknown)
    : null;
}

/**
 * react-select's own pieces, such as `Option`.
 *
 * A select that draws a richer row than a label (a cover, a muted second
 * line) swaps one component out and keeps the shipped one underneath, which
 * is how Stash's own pickers do it.
 */
export function reactSelectComponents(): Record<string, unknown> | null {
  const components = libraries()?.ReactSelect?.components;
  return components && typeof components === "object"
    ? (components as Record<string, unknown>)
    : null;
}

/** Stash's Apollo namespace, which carries `ApolloLink`. */
export function apolloLibraries(): Record<string, unknown> | undefined {
  return libraries()?.Apollo;
}

/** Stash's own Apollo client, the one every request on the page goes through. */
export interface StashClientLike {
  link?: unknown;
  setLink?(link: unknown): void;
}

export function stashClient(): StashClientLike | undefined {
  const service = pluginApi()?.utils?.StashService as
    | { getClient?: () => StashClientLike }
    | undefined;
  try {
    return service?.getClient?.();
  } catch {
    return undefined;
  }
}

function bootstrapComponent(
  name: string
): (props: Record<string, unknown>) => unknown {
  return function NativeComponent(props: Record<string, unknown>) {
    const Component = libraries()?.Bootstrap?.[name];
    if (!Component) return null;
    return React.createElement(Component, props);
  };
}

function bootstrapChild(
  parent: string,
  child: string
): (props: Record<string, unknown>) => unknown {
  return function NativeComponent(props: Record<string, unknown>) {
    const namespace = libraries()?.Bootstrap?.[parent] as
      | Record<string, unknown>
      | undefined;
    const Component = namespace?.[child];
    if (!Component) return null;
    return React.createElement(Component, props);
  };
}

export const Overlay = bootstrapComponent("Overlay");
export const Spinner = bootstrapComponent("Spinner");
export const Popover = forwardComponent("Popover");
export const Badge = bootstrapComponent("Badge");
export const Tabs = bootstrapComponent("Tabs");
export const Tab = bootstrapComponent("Tab");
export const Nav = bootstrapComponent("Nav");
export const NavItem = bootstrapChild("Nav", "Item");
export const NavLink = bootstrapChild("Nav", "Link");
export const Table = bootstrapComponent("Table");
export const ButtonToolbar = bootstrapComponent("ButtonToolbar");
export const ProgressBar = bootstrapComponent("ProgressBar");
export const Collapse = bootstrapComponent("Collapse");

/**
 * React-Bootstrap's `Modal` and its statics.
 *
 * `Modal.Header` and friends are properties of the component, not separate
 * exports of the library, so the child lookup has to go through the namespace.
 */
export const Card = forwardComponent("Card");
export const Alert = bootstrapComponent("Alert");
export const AlertHeading = bootstrapChild("Alert", "Heading");
export const FormSwitch = bootstrapChild("Form", "Switch");
export const FormCheck = bootstrapChild("Form", "Check");
export const Modal = bootstrapComponent("Modal");
export const ModalHeader = bootstrapChild("Modal", "Header");
export const ModalBody = forwardChild("Modal", "Body");
export const ModalFooter = bootstrapChild("Modal", "Footer");
export const ModalTitle = bootstrapChild("Modal", "Title");

function forwardComponent(
  name: string
): (props: Record<string, unknown>) => unknown {
  const component = React.forwardRef(
    (props: Record<string, unknown>, ref: unknown) => {
      const Component = libraries()?.Bootstrap?.[name];
      if (!Component) return null;
      return React.createElement(Component, { ...props, ref });
    }
  );
  return component as unknown as (props: Record<string, unknown>) => unknown;
}

function forwardChild(
  parent: string,
  child: string
): (props: Record<string, unknown>) => unknown {
  const component = React.forwardRef(
    (props: Record<string, unknown>, ref: unknown) => {
      const namespace = libraries()?.Bootstrap?.[parent] as
        | Record<string, unknown>
        | undefined;
      const Component = namespace?.[child];
      if (!Component) return null;
      return React.createElement(Component, { ...props, ref });
    }
  );
  return component as unknown as (props: Record<string, unknown>) => unknown;
}

/**
 * A React-Bootstrap button whose label never wraps.
 *
 * Plugin labels follow the interface language, and a narrow settings column
 * broke two-word labels (「参照…」「テスト」) onto two lines. Every plugin
 * button carries `sdl-btn`, so the fix is one CSS rule instead of a className
 * at every call site; Stash's own buttons are untouched.
 */
export const Button = ((): ((props: Record<string, unknown>) => unknown) => {
  const component = React.forwardRef(
    (props: Record<string, unknown>, ref: unknown) => {
      const Component = libraries()?.Bootstrap?.Button;
      if (!Component) return null;
      const className = [props.className, "sdl-btn"].filter(Boolean).join(" ");
      return React.createElement(Component, { ...props, className, ref });
    }
  );
  return component as unknown as (props: Record<string, unknown>) => unknown;
})();
export const Carousel = bootstrapComponent("Carousel");
export const CarouselItem = bootstrapChild("Carousel", "Item");
export const ButtonGroup = bootstrapComponent("ButtonGroup");
export const Dropdown = bootstrapComponent("Dropdown");
export const DropdownToggle = bootstrapChild("Dropdown", "Toggle");
export const DropdownMenu = bootstrapChild("Dropdown", "Menu");
export const DropdownItem = bootstrapChild("Dropdown", "Item");
export const Form = bootstrapComponent("Form");
export const FormControl = forwardChild("Form", "Control");
export const FormControlFeedback = forwardChild("FormControl", "Feedback");
export const FormGroup = bootstrapChild("Form", "Group");
export const InputGroup = bootstrapComponent("InputGroup");
export const InputGroupAppend = bootstrapChild("InputGroup", "Append");
export const InputGroupPrepend = bootstrapChild("InputGroup", "Prepend");
export const OverlayTrigger = bootstrapComponent("OverlayTrigger");
export const Tooltip = forwardComponent("Tooltip");

export const Mousetrap = {
  bind(keys: string, handler: (event: KeyboardEvent) => void): void {
    libraries()?.Mousetrap?.bind(keys, handler);
  },
  unbind(keys: string, handler?: (event: KeyboardEvent) => void): void {
    libraries()?.Mousetrap?.unbind(keys, handler);
  },
};

/** Native components are wrapped in this; the plugin has nothing to patch. */
export function PatchComponent<T>(_name: string, component: T): T {
  return component;
}

/**
 * React Router's `Link`, so an in-app click keeps the SPA mounted.
 *
 * `to` is a route path in the plugin's own vocabulary (it starts with
 * `DISCOVER_PATH`), the same value `register.route` was given. A host without
 * the router namespace falls back to a plain anchor.
 */
export function RouterLink(props: {
  to: string;
  className?: string;
  title?: string;
  children?: unknown;
}): unknown {
  const Link = libraries()?.ReactRouterDOM?.Link as
    | ((linkProps: unknown) => unknown)
    | undefined;
  if (Link) {
    return React.createElement(
      Link,
      { to: props.to, className: props.className, title: props.title },
      props.children
    );
  }
  return React.createElement(
    "a",
    { href: props.to, className: props.className, title: props.title },
    props.children
  );
}

/**
 * An icon from Stash's Font Awesome namespaces, read lazily.
 *
 * Names are Font Awesome 6 spellings; the plugin targets the current Stash, so
 * there is no alias list for older bundles. `regular` reads the outlined set
 * Stash keeps beside the solid one; a glyph that exists in both is two icons.
 */
function iconDefinition(name: string, regular = false): unknown {
  return new Proxy({} as Record<string, unknown>, {
    get(_target, property: string) {
      const namespace = regular
        ? libraries()?.FontAwesomeRegular
        : libraries()?.FontAwesomeSolid;
      const definition = namespace?.[name] as
        | Record<string, unknown>
        | undefined;
      return definition?.[property];
    },
  });
}

/**
 * The same glyph as a plain `<svg>`, for DOM the plugin builds by hand.
 *
 * The injected tab bar is Stash's own DOM, edited with `createElement`; a React
 * root for one glyph would put a second renderer beside it. Font Awesome's
 * definition carries everything needed — `icon` is
 * `[width, height, aliases, unicode, pathData]` — so the path is copied
 * straight out of the namespace Stash already loaded.
 */
export function iconSvg(name: string): SVGSVGElement | null {
  const definition = libraries()?.FontAwesomeSolid?.[name] as
    | { icon?: [number, number, unknown, string, string | string[]] }
    | undefined;
  const spec = definition?.icon;
  if (!spec) return null;
  const [width, height, , , data] = spec;
  const paths = (Array.isArray(data) ? data : [data]).filter(
    (path): path is string => typeof path === "string" && path.length > 0
  );
  if (!paths.length) return null;
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(width)} ${String(height)}`);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const path of paths) {
    const element = document.createElementNS(namespace, "path");
    element.setAttribute("d", path);
    svg.appendChild(element);
  }
  return svg;
}

export const faCheck = iconDefinition("faCheck");
export const faChevronDown = iconDefinition("faChevronDown");
export const faChevronUp = iconDefinition("faChevronUp");
export const faChevronRight = iconDefinition("faChevronRight");
export const faPlus = iconDefinition("faPlus");
export const faMinus = iconDefinition("faMinus");
export const faCheckCircle = iconDefinition("faCheckCircle");
export const faTimesCircle = iconDefinition("faTimesCircle");
/** The outlined cross: Stash shows it while a chosen row is hovered. */
export const faTimesCircleRegular = iconDefinition("faTimesCircle", true);
export const faUser = iconDefinition("faUser");
export const faTimes = iconDefinition("faTimes");
export const faCaretUp = iconDefinition("faCaretUp");
export const faCaretDown = iconDefinition("faCaretDown");
export const faRandom = iconDefinition("faRandom");
export const faThumbtack = iconDefinition("faThumbtack");
export const faSliders = iconDefinition("faSliders");
export const faCalendar = iconDefinition("faCalendar");
export const faList = iconDefinition("faList");
export const faGripVertical = iconDefinition("faGripVertical");
export const faSquare = iconDefinition("faSquare");
export const faTags = iconDefinition("faTags");
export const faThLarge = iconDefinition("faThLarge");
export const faMagnifyingGlass = iconDefinition("faMagnifyingGlass");
export const faEllipsis = iconDefinition("faEllipsis");
export const faWandMagicSparkles = iconDefinition("faWandMagicSparkles");
export const faArrowUpRightFromSquare = iconDefinition(
  "faArrowUpRightFromSquare"
);
export const faBan = iconDefinition("faBan");
export const faBell = iconDefinition("faBell");
export const faBellSlash = iconDefinition("faBellSlash");
export const faFilter = iconDefinition("faFilter");
export const faRotate = iconDefinition("faRotate");
export const faLink = iconDefinition("faLink");
export const faDownload = iconDefinition("faDownload");
export const faImage = iconDefinition("faImage");
export const faVideo = iconDefinition("faVideo");
export const faCloud = iconDefinition("faCloud");
export const faSatelliteDish = iconDefinition("faSatelliteDish");
export const faFlask = iconDefinition("faFlask");
export const faWarning = iconDefinition("faWarning");
export const faVenus = iconDefinition("faVenus");
export const faHouse = iconDefinition("faHouse");
export const faHardDrive = iconDefinition("faHardDrive");
export const faHeart = iconDefinition("faHeart");
export const faRss = iconDefinition("faRss");
export const faPlayCircle = iconDefinition("faPlayCircle");
export const faHeartCircleMinus = iconDefinition("faHeartCircleMinus");
export const faClock = iconDefinition("faClock");
export const faCalendarCheck = iconDefinition("faCalendarCheck");
export const faCalendarXmark = iconDefinition("faCalendarXmark");
export const faCalendarDays = iconDefinition("faCalendarDays");
export const faFire = iconDefinition("faFire");
export const faPlay = iconDefinition("faPlay");
export const faPause = iconDefinition("faPause");
export const faTrashCan = iconDefinition("faTrashCan");
export const faUsers = iconDefinition("faUsers");
export const faCog = iconDefinition("faCog");
export const faCircleInfo = iconDefinition("faCircleInfo");
export const faEye = iconDefinition("faEye");
export const faEyeSlash = iconDefinition("faEyeSlash");
export const faLinkSlash = iconDefinition("faLinkSlash");
export const faStar = iconDefinition("faStar");
export const faArrowLeft = iconDefinition("faArrowLeft");

export const faMars = iconDefinition("faMars");
export const faVenusMars = iconDefinition("faVenusMars");
export const faNonBinary = iconDefinition("faNonBinary");
export const faTransgender = iconDefinition("faTransgender");
export const faTransgenderAlt = iconDefinition("faTransgenderAlt");
export const faBox = iconDefinition("faBox");

export function Icon(props: Record<string, unknown>): unknown {
  const component = libraries()?.ReactFontAwesome?.FontAwesomeIcon;
  if (!component) return null;
  // A definition proxy answers `undefined` for every property when the running
  // Font Awesome does not know the glyph; handing that to the component throws
  // inside Stash's tree, so a missing icon degrades to no icon.
  const definition = props.icon as Record<string, unknown> | undefined;
  if (!definition?.iconName) return null;
  // Stash's own Icon adds this class; several native rules (the card count
  // buttons' icon spacing, for one) hang off it.
  return React.createElement(component as never, {
    ...props,
    className: `fa-icon ${String(props.className ?? "")}`.trim(),
  });
}

/**
 * Stash's own react-intl, when the host exposes it.
 *
 * The copied components live inside Stash's React tree, so the native hooks
 * answer with Stash's message catalog (labels, `gender_types.*`, ...) in the
 * reader's language without the plugin carrying a second copy of those keys.
 * Older hosts — and the jsdom tests — fall back to the plugin's catalog.
 *
 * The injected tab pane and the scene dialog are separate React roots, so they
 * have no `IntlProvider` above them: the host's `useIntl` exists and still
 * throws there. That is a property of the root, not of the render, so the
 * caught call is stable and the plugin's catalog answers instead. Reading
 * `PluginApi` lazily (not at import) is what lets the same code work in both
 * roots.
 */
type IntlLike = {
  useIntl?: () => {
    formatMessage(
      descriptor: { id: string; defaultMessage?: string },
      values?: Record<string, string | number>
    ): string;
  };
  FormattedMessage?: unknown;
};

function fallbackUseIntl() {
  return {
    formatMessage(
      descriptor: { id: string; defaultMessage?: string },
      values?: Record<string, string | number>
    ): string {
      return tn(descriptor.id, values);
    },
    formatNumber(value: number): string {
      return new Intl.NumberFormat().format(value);
    },
  };
}

export function useIntl(): ReturnType<typeof fallbackUseIntl> {
  const nativeIntl = libraries()?.Intl as IntlLike | undefined;
  const nativeUseIntl = nativeIntl?.useIntl as
    | typeof fallbackUseIntl
    | undefined;
  if (nativeUseIntl) {
    try {
      return nativeUseIntl();
    } catch {
      // No IntlProvider above this root: the plugin catalog answers.
    }
  }
  return fallbackUseIntl();
}

/**
 * Stash's `FormattedMessage`, expressed through the guarded `useIntl`.
 *
 * Rendering the host's component directly would throw in a separate root for
 * the same reason `useIntl` would; going through the catalog-aware formatter
 * gives one answer for both roots.
 */
export function FormattedMessage(props: {
  id: string;
  defaultMessage?: string;
  values?: Record<string, string | number>;
}): unknown {
  const intl = useIntl();
  return intl.formatMessage(
    { id: props.id, defaultMessage: props.defaultMessage },
    props.values
  );
}

export function FormattedNumber(props: { value: number }): unknown {
  return new Intl.NumberFormat().format(props.value);
}

export function useFocus(): [{ current: HTMLInputElement | null }, () => void] {
  const ref = React.useRef<HTMLInputElement | null>(null);
  return [ref, () => ref.current?.focus()];
}

/** Native's src/hooks/debounce: a delayed call with cancel(). */
export function useDebounce<A extends unknown[]>(
  fn: (...args: A) => void,
  delay: number
): ((...args: A) => void) & { cancel(): void } {
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // The timer must call the *current* render's function: it captures the
  // model it was built from, and a stale one writes an older filter back over
  // a criterion added in the meantime (Stash's own hook does this too).
  const latest = React.useRef(fn);
  latest.current = fn;
  const wrapped = ((...args: A) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(...args), delay);
  }) as ((...args: A) => void) & { cancel(): void };
  wrapped.cancel = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  // A pending call belongs to the component that scheduled it. Unmounting
  // clears it, so a view switch cannot fire the old list's filter onto the
  // next one (the sidebar's duration slider was doing exactly that).
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  return wrapped;
}

/** The plugin has no wheel-scroll issue to guard; native needs the call. */
export function useStopWheelScroll(_ref: unknown): void {
  // no-op
}

export { React };

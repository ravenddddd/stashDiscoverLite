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
    unbind(keys: string): void;
  };
  FontAwesomeSolid?: Record<string, unknown>;
  ReactFontAwesome?: { FontAwesomeIcon?: unknown };
}

function libraries(): Libraries | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: { libraries?: Libraries } })
    .PluginApi?.libraries;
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

/**
 * React-Bootstrap's `Modal` and its statics.
 *
 * `Modal.Header` and friends are properties of the component, not separate
 * exports of the library, so the child lookup has to go through the namespace.
 */
export const Modal = bootstrapComponent("Modal");
export const ModalHeader = bootstrapChild("Modal", "Header");
export const ModalBody = bootstrapChild("Modal", "Body");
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

export const Button = forwardComponent("Button");
export const Carousel = bootstrapComponent("Carousel");
export const CarouselItem = bootstrapChild("Carousel", "Item");
export const ButtonGroup = bootstrapComponent("ButtonGroup");
export const Dropdown = bootstrapComponent("Dropdown");
export const DropdownToggle = bootstrapChild("Dropdown", "Toggle");
export const DropdownMenu = bootstrapChild("Dropdown", "Menu");
export const DropdownItem = bootstrapChild("Dropdown", "Item");
export const Form = bootstrapComponent("Form");
export const FormControl = forwardChild("Form", "Control");
export const InputGroup = bootstrapComponent("InputGroup");
export const InputGroupAppend = bootstrapChild("InputGroup", "Append");
export const InputGroupPrepend = bootstrapChild("InputGroup", "Prepend");
export const DropdownDivider = bootstrapChild("Dropdown", "Divider");
export const OverlayTrigger = bootstrapComponent("OverlayTrigger");
export const Tooltip = forwardComponent("Tooltip");
export const PopoverContent = bootstrapChild("Popover", "Content");

export const Mousetrap = {
  bind(keys: string, handler: (event: KeyboardEvent) => void): void {
    libraries()?.Mousetrap?.bind(keys, handler);
  },
  unbind(keys: string): void {
    libraries()?.Mousetrap?.unbind(keys);
  },
};

/** Native components are wrapped in this; the plugin has nothing to patch. */
export function PatchComponent<T>(_name: string, component: T): T {
  return component;
}

/**
 * An icon looked up by any of several names, first match wins.
 *
 * Font Awesome renamed a few glyphs between the versions Stash has shipped
 * (`faSearch` → `faMagnifyingGlass`, `faExternalLinkAlt` →
 * `faArrowUpRightFromSquare`), and the namespace Stash exposes is whichever
 * version it bundles. Trying the modern name before the old one keeps the
 * plugin working on either without pinning it to a Stash release.
 */
function iconDefinition(...names: string[]): unknown {
  return new Proxy(
    {},
    {
      get(_target, property: string) {
        for (const name of names) {
          const definition = libraries()?.FontAwesomeSolid?.[name] as
            | Record<string, unknown>
            | undefined;
          if (definition && definition[property] !== undefined) {
            return definition[property];
          }
        }
        return undefined;
      },
    }
  );
}

export const faCheck = iconDefinition("faCheck");
export const faChevronDown = iconDefinition("faChevronDown");
export const faUser = iconDefinition("faUser");
export const faTimes = iconDefinition("faTimes");
export const faCaretUp = iconDefinition("faCaretUp");
export const faCaretDown = iconDefinition("faCaretDown");
export const faRandom = iconDefinition("faRandom");
export const faThumbtack = iconDefinition("faThumbtack");
export const faList = iconDefinition("faList");
export const faSquare = iconDefinition("faSquare");
export const faTags = iconDefinition("faTags");
export const faThLarge = iconDefinition("faThLarge");
export const faMagnifyingGlass = iconDefinition(
  "faMagnifyingGlass",
  "faSearch"
);
export const faArrowUpRightFromSquare = iconDefinition(
  "faArrowUpRightFromSquare",
  "faExternalLinkAlt",
  "faExternalLinkSquareAlt"
);
export const faBan = iconDefinition("faBan");
export const faFilter = iconDefinition("faFilter");
export const faRotate = iconDefinition("faRotate", "faSyncAlt", "faRefresh");
export const faLink = iconDefinition("faLink", "faLinkSolid");
export const faDownload = iconDefinition("faDownload", "faFileDownload");
export const faImage = iconDefinition("faImage");
export const faCloud = iconDefinition("faCloud");
export const faVenus = iconDefinition("faVenus");
export const faMars = iconDefinition("faMars");
export const faNonBinary = iconDefinition("faNonBinary");
export const faTransgenderAlt = iconDefinition(
  "faTransgenderAlt",
  "faTransgender"
);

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
 * The copied components ask for Stash's own message ids. Their roots are
 * outside Stash's IntlProvider, so the bridge's formatter answers directly.
 */
export function useIntl() {
  return {
    formatMessage(
      descriptor: { id: string },
      values?: Record<string, string | number>
    ): string {
      return tn(descriptor.id, values);
    },
    formatNumber(value: number): string {
      return new Intl.NumberFormat().format(value);
    },
  };
}

export function FormattedMessage(props: {
  id: string;
  values?: Record<string, string | number>;
}): unknown {
  return tn(props.id, props.values);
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
  const wrapped = ((...args: A) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => fn(...args), delay);
  }) as ((...args: A) => void) & { cancel(): void };
  wrapped.cancel = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  return wrapped;
}

/** The plugin has no wheel-scroll issue to guard; native needs the call. */
export function useStopWheelScroll(_ref: unknown): void {
  // no-op
}

export { React };

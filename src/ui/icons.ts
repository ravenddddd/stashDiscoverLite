/**
 * Icons, from the Font Awesome build Stash already has.
 *
 * `PluginApi.libraries` exposes the three FA icon sets and
 * `react-fontawesome`, so a plugin can render the same `<FontAwesomeIcon>` the
 * native UI does instead of copying SVG paths into the bundle. The accessor is
 * lazy: the plugin script may run before PluginApi is assigned, and a missing
 * library degrades to "no glyph" rather than failing the toolbar.
 */
import { React } from "./react";

type FontAwesomeIconComponent = (props: {
  icon: unknown;
  className?: string;
  size?: string;
}) => unknown;

interface PluginLibraries {
  FontAwesomeSolid?: Record<string, unknown>;
  FontAwesomeRegular?: Record<string, unknown>;
  ReactFontAwesome?: { FontAwesomeIcon?: FontAwesomeIconComponent };
}

function libraries(): PluginLibraries | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: { libraries?: PluginLibraries } })
    .PluginApi?.libraries;
}

export interface IconProps {
  /** A FA export name, e.g. `faCaretDown`. */
  name: string;
  className?: string;
  size?: string;
}

/** The native Font Awesome icon, or nothing when the library is unavailable. */
export function Icon({ name, className, size }: IconProps): unknown {
  const libs = libraries();
  const component = libs?.ReactFontAwesome?.FontAwesomeIcon;
  const definition =
    libs?.FontAwesomeSolid?.[name] ?? libs?.FontAwesomeRegular?.[name];
  if (!component || !definition) return null;

  const props: Record<string, unknown> = { icon: definition };
  if (className) props.className = className;
  if (size) props.size = size;
  return React.createElement(component, props);
}

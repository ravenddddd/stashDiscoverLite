/**
 * The bridge copied Stash components import instead of Stash's internals.
 *
 * Copied files change only their import lines: React, Bootstrap and the patch
 * helper come from here. Everything is lazy, because the plugin script can run
 * before `PluginApi` is assigned.
 */
import { React } from "../ui/react";

interface Libraries {
  Bootstrap?: Record<string, unknown>;
}

function libraries(): Libraries | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { PluginApi?: { libraries?: Libraries } })
    .PluginApi?.libraries;
}

/** A lazy pass-through to one of Stash's react-bootstrap components. */
function bootstrapComponent(
  name: string
): (props: Record<string, unknown>) => unknown {
  return function NativeComponent(props: Record<string, unknown>) {
    const Component = libraries()?.Bootstrap?.[name];
    if (!Component) return null;
    return React.createElement(Component, props);
  };
}

export const Overlay = bootstrapComponent("Overlay");
export const Popover = bootstrapComponent("Popover");
export const Badge = bootstrapComponent("Badge");
export const Button = bootstrapComponent("Button");
export const ButtonGroup = bootstrapComponent("ButtonGroup");
export const Dropdown = bootstrapComponent("Dropdown");
export const Form = bootstrapComponent("Form");
export const InputGroup = bootstrapComponent("InputGroup");

/** Native components are wrapped in this; the plugin has nothing to patch. */
export function PatchComponent<T>(_name: string, component: T): T {
  return component;
}

export { React };

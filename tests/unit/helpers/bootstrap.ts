/**
 * Stash's Bootstrap namespace, as far as the tests need it.
 *
 * `native/stash.ts` reads its components lazily, and a component that is not
 * there renders nothing — including its children. jsdom has no Stash, so a
 * test that mounts one of those components installs this first: the overlay
 * passes its children and its overlay through, the tooltip renders its text
 * inline, and a badge renders its content with the caller's class.
 */
// @ts-expect-error -- React is a test-only dependency, deliberately untyped.
import { createElement, Fragment } from "react";

type AnyRecord = Record<string, unknown>;
type Element = unknown;

export function installBootstrapStubs(): void {
  if (typeof window === "undefined") return;
  const target = window as unknown as { PluginApi?: AnyRecord };
  if (!target.PluginApi) target.PluginApi = {};
  const api = target.PluginApi;
  const libraries = (api.libraries as AnyRecord | undefined) ?? {};
  const bootstrap = (libraries.Bootstrap as AnyRecord | undefined) ?? {};
  libraries.Bootstrap = {
    ...bootstrap,
    OverlayTrigger: (props: { children?: Element; overlay?: Element }) =>
      createElement(
        Fragment,
        null,
        props.children ?? null,
        props.overlay ?? null
      ),
    Tooltip: (props: { children?: Element }) =>
      createElement(
        "span",
        { className: "stub-tooltip" },
        props.children ?? null
      ),
    Badge: (props: { className?: string; children?: Element }) =>
      createElement(
        "span",
        {
          className: ["badge", props.className ?? ""].filter(Boolean).join(" "),
        },
        props.children ?? null
      ),
  };
  api.libraries = libraries;
}

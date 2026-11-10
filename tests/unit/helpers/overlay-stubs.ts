/**
 * The overlay content a test wants to read.
 *
 * The base namespace comes from `tests/helpers/native-stubs` (installed once
 * per file by `tests/setup-dom`), where an overlay trigger renders only its
 * child — the trigger is what most assertions are about. A test that asserts
 * the *overlay's* text needs it in the DOM, so it calls this on top: the
 * trigger renders its overlay as a sibling, the tooltip renders its text
 * inline, and a badge keeps the caller's class beside `badge`.
 */
// @ts-expect-error -- React is a test-only dependency, deliberately untyped.
import { createElement, Fragment } from "react";

type AnyRecord = Record<string, unknown>;
type Element = unknown;

export function installOverlayStubs(): void {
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

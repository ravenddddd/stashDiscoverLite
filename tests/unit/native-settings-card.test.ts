// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DISCOVER_PATH, PLUGIN_ID } from "@/constants";
import { installNativeSettingsCardLink } from "@/features/settings/native-card";
import { t } from "@/lib/i18n";

type BeforeHook = (props: unknown) => unknown[];

let hooks: Record<string, BeforeHook>;

/**
 * The host surface the installer reads. Only `patch` matters here; the rest of
 * the stub is what setup-dom already assigned (React, libraries).
 */
function installFakeApi(withPatch = true): void {
  hooks = {};
  const target = window as unknown as { PluginApi?: Record<string, unknown> };
  const api: Record<string, unknown> = { ...(target.PluginApi ?? {}), React };
  if (withPatch) {
    api.patch = {
      before(name: string, hook: BeforeHook) {
        hooks[name] = hook;
      },
      after() {
        /* the installer does not use it */
      },
    };
  } else {
    delete api.patch;
  }
  target.PluginApi = api;
}

function hookFor(name: string): BeforeHook {
  const hook = hooks[name];
  if (!hook) throw new Error(`${name} was not patched`);
  return hook;
}

/** Stash's `PluginSettings` element: `{pluginID, settings}`. */
function pluginSettingsCard(id: string): unknown {
  const PluginSettings = () => null;
  return React.createElement(PluginSettings, { pluginID: id, settings: [] });
}

function group(children: unknown): Record<string, unknown> {
  return {
    // The heading is not the identity — it moves with every release.
    settingProps: { heading: `${PLUGIN_ID} (1.0.0)` },
    // The native row: the manifest link, then Enable/Disable.
    topLevel: React.createElement(
      React.Fragment,
      null,
      React.createElement(
        "a",
        { href: "https://example.test/stashDiscoverLite" },
        "manifest link"
      ),
      React.createElement("button", { type: "button" }, "Enable")
    ),
    children,
  };
}

beforeEach(() => {
  installFakeApi();
  installNativeSettingsCardLink();
});

afterEach(cleanup);

describe("the settings card link", () => {
  it("adds a link to the plugin's own card", () => {
    const props = group([null, pluginSettingsCard(PLUGIN_ID)]);
    const [next] = hookFor("SettingGroup")(props) as [Record<string, unknown>];

    expect(next).not.toBe(props);
    expect(next.children).toBe(props.children);

    const { container } = render(next.topLevel as never);
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(2);
    const [manifest, link] = links;
    expect(link?.getAttribute("href")).toBe(`${DISCOVER_PATH}/settings`);
    expect(link?.className).toContain("btn btn-primary btn-sm");
    expect(link?.textContent).toBe(t("sdl.settings.general.entry"));
    // Between the manifest link and Enable/Disable.
    expect(container.children.item(0)).toBe(manifest);
    expect(container.children.item(1)).toBe(link);
    expect(container.children.item(2)?.tagName).toBe("BUTTON");
    // An anchor, not a button: Collapsable Plugin Settings turns the last
    // button in this row into the enable switch.
    expect(link?.tagName).toBe("A");
  });

  it("goes first when the card has no manifest link", () => {
    const props = group([null, pluginSettingsCard(PLUGIN_ID)]);
    props.topLevel = React.createElement(
      "button",
      { type: "button" },
      "Enable"
    );
    const [next] = hookFor("SettingGroup")(props) as [Record<string, unknown>];

    const { container } = render(next.topLevel as never);
    expect(container.children.item(0)?.tagName).toBe("A");
    expect(container.children.item(1)?.tagName).toBe("BUTTON");
  });

  it("leaves another plugin's card alone", () => {
    const props = group([null, pluginSettingsCard("another-plugin")]);
    const [next] = hookFor("SettingGroup")(props) as unknown[];
    expect(next).toBe(props);
  });

  it("leaves groups that are not plugin cards alone", () => {
    const props = group([React.createElement("div", null, "plain")]);
    const [next] = hookFor("SettingGroup")(props) as unknown[];
    expect(next).toBe(props);
  });

  it("needs the settings list, not just the id", () => {
    const props = group([React.createElement("div", { pluginID: PLUGIN_ID })]);
    const [next] = hookFor("SettingGroup")(props) as unknown[];
    expect(next).toBe(props);
  });

  it("survives a host without the patch api", () => {
    installFakeApi(false);
    expect(() => installNativeSettingsCardLink()).not.toThrow();
  });
});

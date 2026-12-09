/**
 * A link from Stash's own Settings → Plugins card to the plugin's settings
 * view.
 *
 * Stash draws one `SettingGroup` per plugin, and its header row (`topLevel`) is
 * built by `SettingsPluginsPanel` with the manifest link, the optional Reload
 * UI button and Enable/Disable. A plugin with settings is collapsed by default,
 * so that row is the only always-visible strip — which is where the link
 * belongs. The row has no slot for plugins, so it is taken with a patch.
 *
 * Identity is exact: the group's children carry the `<PluginSettings
 * pluginID=...>` element, so the card is found by the plugin id rather than by
 * its heading text (`"<name> (<version>)"`, which moves with every release).
 *
 * The link is an anchor, not a `<button>`, on purpose: the "Collapsable Plugin
 * Settings" plugin adopts the last button in this row as the enable switch, and
 * an anchor is not in that selector.
 */
import { DISCOVER_PATH, PLUGIN_ID } from "@/constants";
import { t } from "@/lib/i18n";
import {
  beforeProps,
  type PluginApiLike,
  pluginApi,
} from "@/native/plugin-api";
import { faCog, Icon, RouterLink } from "@/native/stash";
import { React } from "@/ui/react";

/** The parts of `SettingGroup`'s props the patch reads and rewrites. */
interface SettingGroupProps {
  topLevel?: unknown;
  children?: unknown;
  [key: string]: unknown;
}

/** True when the group is our plugin's card, whatever its heading says. */
function isOurCard(children: unknown): boolean {
  return React.Children.toArray(children).some((child) => {
    const props = child?.props as Record<string, unknown> | undefined;
    return props?.pluginID === PLUGIN_ID && Array.isArray(props?.settings);
  });
}

/** The link itself: the page's gear and its name, in Stash's button shape. */
function SettingsLink(): unknown {
  return (
    <RouterLink
      to={`${DISCOVER_PATH}/settings`}
      className="btn btn-primary btn-sm"
    >
      <Icon icon={faCog} />
      <span>{t("sdl.settings.general.entry")}</span>
    </RouterLink>
  );
}

/**
 * The native row with the button spliced in after the manifest link — between
 * the link and Enable/Disable, where the hand sits.
 *
 * The row is a fragment, so its children are taken apart and rebuilt rather
 * than wrapped: wrapping would put the button in front of the manifest link.
 */
function rowWithLink(topLevel: unknown): unknown {
  const element = topLevel as
    | { props?: { children?: unknown } }
    | null
    | undefined;
  // Only a row built from several children is taken apart; a row that is one
  // element stays whole, so its own children are never mistaken for the row.
  const native = element?.props?.children;
  const children = Array.isArray(native)
    ? React.Children.toArray(native)
    : [topLevel];
  const linkIndex = children.findIndex((child) => {
    const childProps = (child as { props?: { href?: unknown } } | null)?.props;
    return typeof childProps?.href === "string" && childProps.href !== "";
  });
  const at = linkIndex >= 0 ? linkIndex + 1 : 0;
  return React.createElement(
    React.Fragment,
    null,
    ...children.slice(0, at),
    <SettingsLink />,
    ...children.slice(at)
  );
}

export function installNativeSettingsCardLink(): void {
  const Api: PluginApiLike | undefined = pluginApi();
  if (!Api?.React) return;
  try {
    // `beforeProps`, not a bare `[props]`: Stash threads the whole argument
    // list to every later hook, and other plugins' `after` hooks on
    // `SettingGroup` read the render from the third position (see
    // `native/plugin-api.ts`).
    Api.patch.before(
      "SettingGroup",
      beforeProps((rawProps) => {
        const props = rawProps as SettingGroupProps | null | undefined;
        // This runs inside Stash's own render: a throw replaces the whole
        // page with an error screen, so every failure leaves props untouched.
        try {
          if (!props || !isOurCard(props.children)) return props;
          return Object.assign({}, props, {
            // One element in the slot Stash types as a single element: the
            // native controls, with our link spliced in.
            topLevel: rowWithLink(props.topLevel),
          });
        } catch (e) {
          console.warn("[SDL] settings card link failed:", e);
          return props;
        }
      })
    );
  } catch (e) {
    console.warn("[SDL] settings card link patch unavailable:", e);
  }
}

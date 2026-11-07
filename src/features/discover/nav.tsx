/**
 * The Discover nav entry, its route shell and the menu-item switch.
 *
 * Stash renders only the built-in entries in `interface.menuItems`, so a plugin
 * entry has to be both added to that list (through the CheckboxGroup patch,
 * which gives it the same native switch the built-ins have) and rendered by a
 * MainNavBar patch. Registration is synchronous at plugin-script load — the
 * same wave as every other plugin's patches — because the lazy page module
 * loads a settings fetch later and would lose that race.
 *
 * The route shell renders the page once `window.SDR.discoverMount` exists; the
 * page module signals readiness with "sdr:discover-ready" and the shell also
 * polls, because React's passive effects can run after that event fired.
 */
import { callGQL } from "@/api/stash";
import { t } from "@/lib/i18n";
import { type PluginApiLike, pluginApi } from "@/native/plugin-api";
import { faSatelliteDish, Icon } from "@/native/stash";
import { dpCachedUnread, notifyMuted } from "@/stores/follow-poll";
import { discoverCachedOn, injectDiscoverScript } from "./loader";

/** The props the two patches carry; both arrive from Stash's own render. */
interface PatchProps {
  groupId?: string;
  items?: Array<Record<string, unknown>>;
  children?: unknown;
  [key: string]: unknown;
}

/** The shape a Stash component is called through; JSX only needs a callback. */
type AnyComponent = (props: Record<string, unknown>) => unknown;

/** The configuration query answers this page needs. */
interface ConfigurationData {
  configuration?: {
    interface?: { menuItems?: string[] };
    plugins?: Record<string, Record<string, unknown>>;
  };
}

export function installDiscoverEntry(): void {
  if (!discoverCachedOn()) return;
  const Api: PluginApiLike | undefined = pluginApi();
  if (!Api?.React) return;
  const api = Api;
  const React = Api.React;
  const NotRendered: AnyComponent = () => null;
  const Nav =
    ((Api.libraries.Bootstrap.Nav as { Link?: AnyComponent } | undefined)?.Link ??
    NotRendered);
  const NavLink =
    (Api.libraries.ReactRouterDOM.NavLink as AnyComponent | undefined) ??
    NotRendered;


  // ── The native "menu item" switch (2026-10-30, following binge) ─────
  // Stash's MainNavbar only renders the *built-in* entries listed in
  // interface.menuItems; a plugin entry never renders itself. To make ours
  // selectable like a built-in, two things are needed:
  //   1) patch CheckboxGroup so stashDiscover-ravend joins the
  //      groupId="menu-items" items — the settings page then shows the same
  //      native switch as Films / Performers / Tags;
  //   2) patch MainNavBar.MenuItems and read menuItems ourselves.
  // From the user's side this is identical to a built-in: unticking only
  // hides the entry, a direct link to /plugins/stashDiscover-ravend still
  // opens (the route is always registered). enableDiscoverPage remains the
  // hard off switch and wins: it returns above, so the entry is never
  // registered at all.
  const NAV_ID = "stashDiscover-ravend";
  // A temporary override while the first seed finishes and Stash's
  // configuration query has not refreshed yet.
  let forceNav = false;

  // CheckboxGroup's headingID goes through Stash's own intl, whose
  // dictionary does not know a plugin id and falls back to the string
  // passed in — so pass the label the catalogs already have.
  function navHeading(): string {
    return t("dp.shell.title");
  }

  try {
    Api.patch.before("CheckboxGroup", (rawProps) => {
      const props = rawProps as PatchProps | null | undefined;
      // This runs inside Stash's own render: a throw replaces the whole UI
      // with an error page, settings page included, so always return as-is.
      try {
        if (props?.groupId !== "menu-items" || !Array.isArray(props.items))
          return [props];
        const has = props.items.some((item) => item?.id === NAV_ID);
        if (has) return [props];
        return [
          Object.assign({}, props, {
            items: props.items.concat([
              { id: NAV_ID, headingID: navHeading() },
            ]),
          }),
        ];
      } catch (e) {
        console.warn("[SDR] menu-items patch failed:", e);
        return [props];
      }
    });
  } catch (e) {
    console.warn("[SDR] CheckboxGroup patch unavailable:", e);
  }

  // Seed once on first install: a fresh Stash does not put an unknown id
  // into menuItems, so without seeding the entry disappears after the
  // upgrade and the user reads that as broken. The plugin config's
  // navSeeded records "we already seeded"; a later absence is the user's
  // own choice.
  //
  // Two traps (binge hit them; copied here):
  //  · configurePlugin *replaces* the whole map rather than merging, so the
  //    full read-back config must be sent; writing only navSeeded would
  //    delete jackettApiKey and the rest.
  //  · This runs while the plugin script loads, not inside render — use a
  //    plain fetch, not a GQL hook.
  function seedNavOnce(): Promise<unknown> {
    return callGQL("query{configuration{interface{menuItems}plugins}}")
      .then((data) => {
        const cfg = (data as ConfigurationData | null | undefined)
          ?.configuration;
        const items = cfg?.interface?.menuItems || [];
        if (items.indexOf(NAV_ID) !== -1) return null; // already in the menu
        const mine = cfg?.plugins?.[NAV_ID] || {};
        if (mine.navSeeded) return null; // removed on purpose
        return callGQL(
          "mutation($items:[String!]){configureInterface(input:{menuItems:$items}){menuItems}}",
          { items: items.concat([NAV_ID]) }
        )
          .then(() =>
            callGQL(
              "mutation($id:ID!,$input:Map!){configurePlugin(plugin_id:$id,input:$input)}",
              {
                id: NAV_ID,
                input: Object.assign({}, mine, { navSeeded: true }),
              }
            )
          )
          .then(() => {
            forceNav = true;
          });
      })
      .catch((e: unknown) => {
        // Non-fatal: worst case the entry does not show and the user can
        // tick it in the settings.
        console.warn("[SDR] nav seed failed:", e);
      });
  }

  try {
    void seedNavOnce();
  } catch (e) {
    console.warn("[SDR] nav seed skipped:", e);
  }

  // Whether the entry shows: Stash's menuItems is the source of truth, the
  // same rule as for built-ins. When the configuration cannot be read, show
  // it — an entry must never vanish silently because one read failed.
  // The hook must be called outside the try, in a stable order: it runs
  // inside Stash's own render frame, and changing whether it is called
  // changes the hook count and crashes.
  function navEnabled(): boolean {
    const hook = api.GQL.useConfigurationQuery;
    let data: unknown = null;
    try {
      data = hook().data;
    } catch {
      return true;
    }
    const items = (data as ConfigurationData | null | undefined)?.configuration
      ?.interface?.menuItems;
    if (!items) return true; // the configuration has not arrived yet
    return items.indexOf(NAV_ID) !== -1 || forceNav;
  }

  let navUnread = dpCachedUnread(); // §10: restore the badge from the poll cache on hard refresh

  function navIcon(className: string): unknown {
    return <Icon icon={faSatelliteDish} className={className} />;
  }

  // Nav item with unread badge; hides itself on "sdr:discover-disabled"
  // (stale localStorage cache said on, settings fetch corrected to off);
  // re-renders on "sdr:locale-changed" (first paint may precede locale init)
  // and "sdr:notify-changed" (§6.4 mute toggle hides the badge instantly).
  function DiscoverNavItem(): unknown {
    const s = React.useState(navUnread);
    const lc = React.useState(0); // bump to re-render after locale/mute init
    React.useEffect(() => {
      const h = (e: Event) => {
        navUnread = (e as CustomEvent<number>).detail || 0;
        s[1](navUnread);
      };
      const off = () => {
        s[1](-1);
      };
      const loc = () => {
        lc[1]((value) => value + 1);
      }; // functional bump: the closure's lc[0] goes stale after the first fire
      window.addEventListener("sdr:unread-changed", h);
      window.addEventListener("sdr:discover-disabled", off);
      window.addEventListener("sdr:locale-changed", loc);
      window.addEventListener("sdr:notify-changed", loc);
      return () => {
        window.removeEventListener("sdr:unread-changed", h);
        window.removeEventListener("sdr:discover-disabled", off);
        window.removeEventListener("sdr:locale-changed", loc);
        window.removeEventListener("sdr:notify-changed", loc);
      };
    }, []);
    const unread = s[0];
    if (unread < 0) return null; // disabled mid-session
    const muted = notifyMuted();
    const showBadge = unread > 0 && !muted;
    const to =
      "/plugins/stashDiscover-ravend" + (showBadge ? "?view=follow" : "");
    return (
      <Nav
        as="div"
        eventKey="/plugins/stashDiscover-ravend"
        className="col-4 col-sm-3 col-md-2 col-lg-auto"
      >
        <NavLink
          exact
          to={to}
          activeClassName="active"
          className="minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center btn btn-primary sdr-nav-item"
        >
          {navIcon("nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0")}
          <span>{t("dp.shell.title")}</span>
          {showBadge ? (
            <span className="sdr-nav-badge">
              {unread > 99 ? "99+" : String(unread)}
            </span>
          ) : null}
        </NavLink>
      </Nav>
    );
  }

  // Route shell: renders the real page from window.SDR.discoverMount once
  // discover.js signals ready; loading dots before that; a note if the
  // setting turned out to be off. Readiness has TWO channels: the
  // "sdr:discover-ready" event (fast path) and a direct flag poll (safety
  // net) — React runs passive effects after commit, so on a hard refresh
  // the event can fire in that gap, before the listener attaches, and the
  // shell would wait forever. The poll also degrades to an error + retry
  // if the module never arrives (~30s) and keeps watching, so a retry
  // that lands still flips the page.
  function DiscoverRouteShell(): unknown {
    const s = React.useState(window.SDR?.discoverMount ? 1 : 0);
    const att = React.useState(0); // retry counter: re-arms the poll
    React.useEffect(() => {
      const ready = () => {
        s[1](window.SDR?.discoverMount ? 1 : 0);
      };
      const off = () => {
        s[1](-1);
      };
      window.addEventListener("sdr:discover-ready", ready);
      window.addEventListener("sdr:discover-disabled", off);
      let ticks = 0;
      const poll = setInterval(() => {
        if (window.SDR?.discoverMount) {
          s[1](1);
          return;
        }
        // 30s (150 × 200ms) before declaring failure. It used to be 20s: on
        // a busy Stash the injected page can take longer than that to be ready,
        // Stuck on "module failed to load"; a refresh fixed it (forum
        // report 2026-10-29). Wait this once — no second extension.
        if (++ticks > 150) s[1]((value) => (value === -1 ? value : -2)); // never downgrade the "disabled" note
      }, 200);
      return () => {
        clearInterval(poll);
        window.removeEventListener("sdr:discover-ready", ready);
        window.removeEventListener("sdr:discover-disabled", off);
      };
    }, [att[0]]);
    const st = s[0];
    if (st < 0) {
      if (st === -2 && !window.SDR?.discoverMount) {
        const retry = () => {
          s[1](0);
          att[1]((value) => value + 1);
          injectDiscoverScript(true);
        };
        return (
          <div className="sdr-dp-page">
            <div className="sdr-dp-state">
              {t("dp.route.loadFailed")}
              <button type="button" className="sdr-dp-retry" onClick={retry}>
                {t("dp.state.retry")}
              </button>
            </div>
          </div>
        );
      }
      return (
        <div className="sdr-dp-page">
          <div className="sdr-dp-state">{t("dp.route.disabled")}</div>
        </div>
      );
    }
    if (st === 0 || !window.SDR?.discoverMount) {
      return (
        <div className="sdr-dp-page">
          <div className="sdr-dp-state">
            <span className="sdr-dp-loading-dots">
              <i />
              <i />
              <i />
            </span>
          </div>
        </div>
      );
    }
    const Mount = window.SDR?.discoverMount as AnyComponent | undefined;
    return Mount ? <Mount /> : null;
  }

  try {
    // The before-hook merges into props.children (binge's approach): an
    // after-hook only edits the rendered result, and two plugins rebuilding
    // children in an after-hook overwrite each other. This callback runs
    // under Stash's top error boundary, so a throw is a white screen:
    // everything inside is try/catch and any failure returns the props
    // untouched.
    Api.patch.before("MainNavBar.MenuItems", (rawProps) => {
      const props = rawProps as PatchProps | null | undefined;
      try {
        if (!props) return [props];
        if (!navEnabled()) return [props];
        const children: unknown[] = React.Children.toArray(props.children);
        const has = children.some(
          (child) =>
            (child as { type?: unknown } | null)?.type === DiscoverNavItem
        );
        if (has) return [props];
        children.push(<DiscoverNavItem key="sdr-discover" />);
        return [Object.assign({}, props, { children: children })];
      } catch (e) {
        console.warn("[SDR] nav patch failed:", e);
        return [props];
      }
    });
    Api.register.route(
      "/plugins/stashDiscover-ravend",
      DiscoverRouteShell as never
    );
  } catch (e) {
    console.warn("[SDR] discover entry registration failed:", e);
  }
}

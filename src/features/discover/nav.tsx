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
 * The route shell renders the page once `window.SDR.discoverMount` exists. The
 * page module settles one readiness promise (`loader.discoverSignal`); awaiting
 * it has no event/listener race and needs no polling.
 */
import { callGQL } from "@/api/stash";
import { DISCOVER_PATH } from "@/constants";
import { t } from "@/lib/i18n";
import { type PluginApiLike, pluginApi } from "@/native/plugin-api";
import {
  Alert,
  Button,
  faSatelliteDish,
  Icon,
  NavLink as BootstrapNavLink,
  Spinner,
} from "@/native/stash";
import {
  discoverCachedOn,
  discoverSignal,
  injectDiscoverScript,
} from "./loader";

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
  const RouterNavLink =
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
  // hides the entry, a direct link to the page URL still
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

  function navIcon(className: string): unknown {
    return <Icon icon={faSatelliteDish} className={className} />;
  }

  // The nav item hides itself on "sdr:discover-disabled" (a stale
  // localStorage cache said on, the settings fetch corrected it to off) and
  // re-renders on "sdr:locale-changed" (the first paint may precede locale
  // init).
  function DiscoverNavItem(): unknown {
    const [hidden, setHidden] = React.useState(false);
    const lc = React.useState(0);
    React.useEffect(() => {
      const off = () => setHidden(true);
      const loc = () => lc[1]((value) => value + 1);
      window.addEventListener("sdr:discover-disabled", off);
      window.addEventListener("sdr:locale-changed", loc);
      return () => {
        window.removeEventListener("sdr:discover-disabled", off);
        window.removeEventListener("sdr:locale-changed", loc);
      };
    }, []);
    if (hidden) return null;
    // Same DOM Stash builds for a built-in entry: `Nav.Link as="div"` is a
    // div.nav-link wrapping one link. A link inside a link is invalid HTML,
    // and the browser reparents the inner one — the entry then drifts to
    // wherever the parser put it. The link itself is a native `Button` with
    // the router's NavLink as its element, which is what LinkContainer does
    // for the built-ins.
    return (
      <BootstrapNavLink
        as="div"
        className="col-4 col-sm-3 col-md-2 col-lg-auto"
      >
        <Button
          as={RouterNavLink}
          to={DISCOVER_PATH}
          activeClassName="active"
          className="minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center sdr-nav-item"
        >
          {navIcon("nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0")}
          <span>{t("dp.shell.title")}</span>
        </Button>
      </BootstrapNavLink>
    );
  }

  // Route shell: renders the real page from window.SDR.discoverMount once the
  // page module has mounted; loading dots before that; a note if the setting
  // turned out to be off. The page is a separate script, so readiness is one
  // promise the loader settles (see loader.discoverSignal): awaiting it has no
  // event/listener race, and no polling. The disabled event still arrives on
  // its own, because the settings check can land after the page mounted.
  // The host's router (Stash bundles react-router-dom and exposes it here).
  // Older builds may not export the hooks; the page then watches the window.
  const routerLib = Api.libraries.ReactRouterDOM as Record<string, unknown>;
  const useLocation = routerLib.useLocation as
    | (() => { pathname?: string; search?: string })
    | undefined;
  const useHistory = routerLib.useHistory as
    | (() => { push(path: string): void })
    | undefined;

  function DiscoverRouteShell(): unknown {
    const [status, setStatus] = React.useState<
      "loading" | "ready" | "disabled" | "failed"
    >(window.SDR?.discoverMount ? "ready" : "loading");
    const [attempt, setAttempt] = React.useState(0);
    // The hooks exist for this install or they do not: the condition is a
    // constant, so the hook order never changes between renders.
    // biome-ignore lint/correctness/useHookAtTopLevel: the host either exposes the router hooks or does not; that cannot change mid-session.
    const location = useLocation ? useLocation() : undefined;
    // biome-ignore lint/correctness/useHookAtTopLevel: same as above.
    const history = useHistory ? useHistory() : undefined;

    React.useEffect(() => {
      let live = true;
      const timer = setTimeout(() => {
        if (live) {
          setStatus((current) => (current === "loading" ? "failed" : current));
        }
      }, 30_000);
      const off = () => {
        setStatus("disabled");
      };
      window.addEventListener("sdr:discover-disabled", off);
      void discoverSignal().then((state) => {
        if (live) setStatus(state);
      });
      return () => {
        live = false;
        clearTimeout(timer);
        window.removeEventListener("sdr:discover-disabled", off);
      };
    }, [attempt]);

    const Mount = window.SDR?.discoverMount as AnyComponent | undefined;
    if (status === "failed" || (status === "ready" && !Mount)) {
      const retry = () => {
        setStatus("loading");
        setAttempt((value) => value + 1);
        injectDiscoverScript(true);
      };
      return (
        <div className="sdr-dp-page">
          <div className="ErrorMessage-container sdr-dp-state">
            <Alert variant="danger" className="ErrorMessage">
              <div>
                {t("dp.route.loadFailed")}
                <Button variant="secondary" size="sm" onClick={retry}>
                  {t("dp.state.retry")}
                </Button>
              </div>
            </Alert>
          </div>
        </div>
      );
    }
    if (status === "disabled") {
      return (
        <div className="sdr-dp-page">
          <div className="sdr-dp-state">{t("dp.route.disabled")}</div>
        </div>
      );
    }
    if (status === "ready" && Mount) {
      return <Mount location={location} history={history} />;
    }
    return (
      <div className="sdr-dp-page">
        <div className="LoadingIndicator sdr-dp-state">
          <Spinner animation="border" role="status">
            <span className="sr-only">{t("dp.state.loading")}</span>
          </Spinner>
        </div>
      </div>
    );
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
    // The view is a path segment (`/overview`, `/latest`, ...), so a view can
    // be linked and reloaded; the page itself reads it from the location.
    Api.register.route(`${DISCOVER_PATH}/:view?`, DiscoverRouteShell as never);
  } catch (e) {
    console.warn("[SDR] discover entry registration failed:", e);
  }
}

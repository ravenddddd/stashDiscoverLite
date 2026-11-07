/**
 * The plugin's main bundle entry.
 *
 * Everything it used to hold now lives in modules under `src/`; this file is
 * what esbuild bundles as `stashDiscover-ravend.js`, and it is also the point
 * where the plugin becomes a plugin — `installPlugin` installs the i18n
 * bridge, starts the server store, registers the Discover entry and the
 * settings patch, and starts watching for navigation.
 */
import { installPlugin } from "./init";

installPlugin();

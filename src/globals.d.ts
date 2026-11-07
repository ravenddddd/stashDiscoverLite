/**
 * The main bundle's global surface.
 *
 * The Discover page is a separate script that cannot import these modules, so
 * it reads them off `window.SDR`. Only the two keys anything statically needs
 * are typed; the rest is a name-keyed bag until the page is split (then the
 * object shrinks to `discoverMount` and the store bridge).
 */
declare global {
  interface Window {
    SDR?: {
      version: string;
      discoverMount?: unknown;
      store?: unknown;
      [key: string]: unknown;
    };
  }
}

export {};

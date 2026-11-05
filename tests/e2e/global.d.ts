/**
 * What the browser exposes from the main bundle. The plugin adds these to
 * `window`; declaring the shape here lets the end-to-end tests read them
 * without reaching for `any`.
 */
declare global {
  interface Window {
    SDR?: {
      version: string;
      discoverMount?: unknown;
    };
  }
}

export {};

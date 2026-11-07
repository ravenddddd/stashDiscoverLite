/**
 * The pieces of the main bundle's bridge the Discover page's views still need.
 *
 * Each is one call into `window.SDR`; keeping them here means a view reads one
 * typed function instead of reaching into the global.
 */

interface BridgeShape {
  cacheImage?(img: HTMLImageElement, url: string, fallback: string): void;
  brandNameForEndpoint?(endpoint: string, name?: string): string;
  boxWebBase?(endpoint: string): string;
  boxPerfDetail?(
    endpoint: string,
    apiKey: string,
    stashId: string,
    timeout: number
  ): Promise<Record<string, unknown> | null>;
  callBoxSceneList?(
    box: { endpoint: string; api_key?: string; apiKey?: string },
    input: Record<string, unknown>,
    timeout: number
  ): Promise<{ scenes?: unknown[] } | null>;
  bindOverlayClose?(overlay: HTMLElement, close: () => void): void;
  guardScrollChain?(overlay: HTMLElement): void;
  modalBack?: {
    hold(close: () => void): number;
    release(id: number): void;
  };
  toast?(text: string, options?: Record<string, unknown>): void;
  dpIgnore?: Record<string, unknown>;
  store?: Record<string, unknown>;
  layoutCardGrid?(): void;
  appUrl?(path: string): string;
  syncStickyEnv?(): void;
  BOX_TIMEOUT_MS?: number;
  localDateStr?(date: Date): string;
}

function bridge(): BridgeShape | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { SDR?: BridgeShape }).SDR;
}

/** The cached file for `url`, else the URL, else the fallback image. */
export function cacheImage(
  img: HTMLImageElement,
  url: string,
  fallback: string
): void {
  bridge()?.cacheImage?.(img, url, fallback);
}

export function brandName(endpoint: string): string {
  return bridge()?.brandNameForEndpoint?.(endpoint) ?? endpoint;
}

/** The brand name, or the box's own name when the bridge knows neither. */
export function brandNameWith(endpoint: string, name?: string): string {
  return bridge()?.brandNameForEndpoint?.(endpoint, name) ?? name ?? endpoint;
}

/** Mirrors the notification switch into the server store. */
export function storeNotify(value: string): void {
  const store = bridge()?.store as
    | { notify?(value: unknown): void }
    | undefined;
  store?.notify?.(value);
}

export function boxWebBase(endpoint: string): string {
  return bridge()?.boxWebBase?.(endpoint) ?? endpoint;
}

export function boxPerfDetail(
  endpoint: string,
  apiKey: string,
  stashId: string,
  timeout: number
): Promise<Record<string, unknown> | null> {
  return (
    bridge()?.boxPerfDetail?.(endpoint, apiKey, stashId, timeout) ??
    Promise.resolve(null)
  );
}

export function callBoxSceneList(
  box: { endpoint: string; api_key?: string; apiKey?: string },
  input: Record<string, unknown>,
  timeout: number
): Promise<{ scenes?: unknown[] } | null> {
  return (
    bridge()?.callBoxSceneList?.(box, input, timeout) ?? Promise.resolve(null)
  );
}

export function bindOverlayClose(
  overlay: HTMLElement,
  close: () => void
): void {
  bridge()?.bindOverlayClose?.(overlay, close);
}

export function guardScrollChain(overlay: HTMLElement): void {
  bridge()?.guardScrollChain?.(overlay);
}

export function holdBackButton(close: () => void): number {
  return bridge()?.modalBack?.hold(close) ?? 0;
}

export function releaseBackButton(id: number): void {
  if (id) bridge()?.modalBack?.release(id);
}

export function toast(text: string, options?: Record<string, unknown>): void {
  bridge()?.toast?.(text, options);
}

export function ignorePerformer(input: Record<string, unknown>): IgnoreResult {
  return ignoreBridge()?.ignorePerformer?.(input) ?? { ok: false };
}

export function removePerformerIgnore(key: string): void {
  removeIgnore("performers", key);
}

export function layoutCardGrid(): void {
  bridge()?.layoutCardGrid?.();
}

/** A Stash route under the plugin's own app URL. */
export function appUrl(path: string): string {
  return bridge()?.appUrl?.(path) ?? path;
}

/** Recomputes the sticky offsets from the current Stash header. */
export function syncStickyEnv(): void {
  try {
    bridge()?.syncStickyEnv?.();
  } catch {
    /* the selection bar simply keeps the old offset */
  }
}

/** The main bundle's request timeout for box calls. */
export function boxTimeout(): number {
  return bridge()?.BOX_TIMEOUT_MS || 25_000;
}

/** The ignore store's whole surface, as the ignored view uses it. */
export function ignoreStore(): Record<string, unknown> | undefined {
  return bridge()?.dpIgnore;
}

interface IgnoreResult {
  ok: boolean;
  key?: string;
  dropped?: number;
}

interface IgnoreStoreShape {
  isSceneIgnored?(endpoint: string, sceneId: string): boolean;
  isPerformerIgnored?(endpoint: string, stashId: string): boolean;
  ignoreScene?(item: Record<string, unknown>): IgnoreResult;
  ignorePerformer?(input: Record<string, unknown>): IgnoreResult;
  remove?(kind: string, key: string): unknown;
}

function ignoreBridge(): IgnoreStoreShape | undefined {
  return bridge()?.dpIgnore as IgnoreStoreShape | undefined;
}

export function isSceneIgnored(endpoint: string, sceneId: string): boolean {
  return !!ignoreBridge()?.isSceneIgnored?.(endpoint, sceneId);
}

export function isPerformerIgnored(endpoint: string, stashId: string): boolean {
  return !!ignoreBridge()?.isPerformerIgnored?.(endpoint, stashId);
}

/** Records a scene in the ignore store; the store reports any cap drop. */
export function ignoreSceneItem(item: Record<string, unknown>): IgnoreResult {
  return ignoreBridge()?.ignoreScene?.(item) ?? { ok: false };
}

export function removeIgnore(kind: string, key: string): void {
  ignoreBridge()?.remove?.(kind, key);
}

export function localDateStr(date: Date): string {
  const value = bridge()?.localDateStr?.(date);
  if (value) return value;
  return date.toISOString().slice(0, 10);
}

/** Opens the scene modal through the main bundle, whose state it carries. */
/**
 * Ask the main bundle for a sync pass, if the reader has that setting on.
 *
 * The queue lives in the main bundle (it owns the box client and the rate
 * limiter), so the page can only ask through the bridge. The call is
 * rate-limited there, and this is deliberately fire-and-forget: a page that
 * waits for a crawl would paint nothing.
 */
export function requestSyncOnOpen(): void {
  const sdr = bridge() as { syncOnOpen?(): void } | undefined;
  try {
    sdr?.syncOnOpen?.();
  } catch {
    /* the page still loads from whatever the store holds */
  }
}

export function openSceneModal(item: unknown, anchor: Element | null): void {
  const sdr = bridge() as
    | { openModal?(item: unknown, anchor: Element | null): void }
    | undefined;
  sdr?.openModal?.(item, anchor);
}

/** Drops the main bundle's negative image cache (failed cover URLs). */
export function clearAllImgFail(): void {
  const main = bridge() as { clearAllImgFail?(): void } | undefined;
  try {
    main?.clearAllImgFail?.();
  } catch {
    /* a refresh is still useful without it */
  }
}

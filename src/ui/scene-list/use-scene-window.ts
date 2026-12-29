/**
 * One React surface's paged read, in the shared machine.
 *
 * A surface supplies where the page lives, what one read is, and what an
 * answer means; the hook owns the `PagedList`, the page on screen, the
 * spinner and the error, and opens the page the address asks for when the
 * list changes. The controller-driven surfaces (the injected tab, the
 * Discover feeds) build their `PagedList` directly: they outlive the React
 * tree, so a hook cannot own theirs.
 */
import {
  PagedList,
  type PagedApply,
  type PagedListHost,
  type PagedPage,
} from "@/data/paged-list";
import { quietRefresh } from "@/data/quiet-refresh";
import type { SceneListControllerHost } from "@/data/scene-list-controller";
import type { SceneWindowSource } from "@/data/scene-window";
import { React } from "@/ui/react";

interface SceneWindowHostBase<Page extends PagedPage> {
  /** Whether a read may start yet (the profile, the source). */
  ready(): boolean;
  /** The read's identity: same string, same list. */
  signature(): string;
  /** The page the surface wants on screen; a change opens it. */
  requestedPage(): number;
  setPage(page: number): void;
  perPage(): number;
  /** The surface's words for a failed read. */
  errorText(failure: unknown): string;
  /**
   * Paint the stored rows first, then re-read behind them (the injected
   * tab's cold paint). A blocking read otherwise.
   */
  quickPaint?: boolean;
  /** A background re-read failed; the rows stay and the surface says why. */
  refreshError?(failure: unknown): void;
  /** Mirror whatever rides beside the rows (counts, freshness). */
  applied?(page: Page, meta: PagedApply): void;
  /**
   * A value whose change asks for a quiet refresh behind the rows on screen.
   * Only the surface on screen should pass it; the caller keeps its rows and
   * decision projection visible while the read runs.
   */
  refreshToken?: number;
}

/**
 * What one surface must supply to the shared read: either a source for the
 * default machine, or a surface-specific machine built from the host.
 */
export type SceneWindowHost<Page extends PagedPage> =
  SceneWindowHostBase<Page> &
    (
      | { source(): SceneWindowSource<Page>; createList?: never }
      | {
          source?: never;
          createList(host: SceneListControllerHost<Page>): PagedList<Page>;
        }
    );

export interface SceneWindowHandles<Page extends PagedPage> {
  /** The last answer; null before the first one, or after a failure. */
  page: Page | null;
  loading: boolean;
  /** The failure in the surface's words; null when the last read worked. */
  error: string | null;
  /** A background re-read is in flight (the quick paint is on screen). */
  refreshing: boolean;
  /** That re-read failed; the rows on screen stand, with a retry. */
  refreshFailed: boolean;
  /** Turn to a page (queued while another read runs). */
  goTo(page: number): Promise<void>;
  /** The machine, for the surface's own first paint or refresh. */
  list: PagedList<Page>;
}

export function useSceneWindow<Page extends PagedPage>(
  host: SceneWindowHost<Page>
): SceneWindowHandles<Page> {
  // The machine is built once; its callbacks read the latest host object.
  const latest = React.useRef(host);
  latest.current = host;
  const [page, setPage] = React.useState<Page | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [refreshFailed, setRefreshFailed] = React.useState(false);
  // The rows painted so far, for the background read's failure branch. A
  // ref because the refresh can answer before React re-renders the page.
  const painted = React.useRef<Page | null>(null);
  // The page this hook already opened, so a render for the same list does not
  // read it again (and a page turn the reader made is not repeated).
  const opened = React.useRef<{ key: string; page: number } | null>(null);
  const listRef = React.useRef<PagedList<Page> | null>(null);
  if (!listRef.current) {
    const read: PagedListHost<Page>["read"] = (wanted, options) => {
      const source = latest.current.source;
      if (!source) throw new Error("the list has no source");
      return source().read(wanted, options);
    };
    const callbacks = {
      signature: () => latest.current.signature(),
      page: () => latest.current.requestedPage(),
      setPage: (next: number) => {
        const key = latest.current.signature();
        if (opened.current?.key === key) opened.current.page = next;
        latest.current.setPage(next);
      },
      perPage: () => latest.current.perPage(),
      read,
      apply: (result: Page, meta: PagedApply) => {
        painted.current = result;
        setPage(result);
        setError(null);
        setRefreshFailed(false);
        latest.current.applied?.(result, meta);
        return true;
      },
      error: (failure: unknown) => {
        // A failed read is the shell's error panel, not an empty list.
        painted.current = null;
        setPage(null);
        setError(latest.current.errorText(failure));
      },
    };
    listRef.current = latest.current.createList
      ? latest.current.createList({
          ...callbacks,
          onStatus: (status) => setLoading(status.loading),
        })
      : new PagedList<Page>({ ...callbacks, loading: setLoading });
  }
  const list = listRef.current;

  const key = host.signature();
  const wanted = Math.max(1, host.requestedPage());
  const ready = host.ready();
  const refreshToken = host.refreshToken;
  const refreshQuietly = (isLive: () => boolean): Promise<boolean> =>
    quietRefresh(list, {
      onStart: () => {
        setRefreshing(true);
        setRefreshFailed(false);
      },
      onFailure: (failure) => {
        if (!isLive()) return;
        if (painted.current) {
          setRefreshFailed(true);
          latest.current.refreshError?.(failure);
          return;
        }
        // Nothing was painted first: this is the list's failure.
        setPage(null);
        setError(latest.current.errorText(failure));
      },
      onFinish: () => {
        if (isLive()) setRefreshing(false);
      },
    });
  React.useEffect(() => {
    if (!ready) return;
    if (opened.current?.key === key && opened.current.page === wanted) return;
    const keyChanged = opened.current !== null && opened.current.key !== key;
    if (keyChanged) {
      // Another entity or filter: the old rows and window are not this list's.
      list.reset();
      painted.current = null;
      setPage(null);
      setError(null);
      setRefreshing(false);
      setRefreshFailed(false);
    }
    opened.current = { key, page: wanted };
    const hostNow = latest.current;
    if (hostNow.quickPaint !== true) {
      void list.open(wanted);
      return;
    }
    // The tab's cold paint: the stored rows now, the source behind them.
    // A list that changed under this chain opens its own round; the old chain
    // must not read the same window again or end the new one's spinner.
    let live = true;
    void list
      .firstPaint()
      .catch(() => undefined)
      .then(() => {
        if (!live) return;
        return refreshQuietly(() => live);
      });
    return () => {
      live = false;
    };
  }, [list, key, wanted, ready]);

  // A caller's decision repaint keeps the rows on screen while the
  // authoritative read runs behind them, the way the Discover datasets do.
  const lastRefreshToken = React.useRef(refreshToken);
  React.useEffect(() => {
    if (refreshToken === undefined) return;
    if (refreshToken === lastRefreshToken.current) return;
    if (
      !ready ||
      opened.current?.key !== key ||
      !painted.current ||
      list.loading
    ) {
      return;
    }
    lastRefreshToken.current = refreshToken;
    let live = true;
    void refreshQuietly(() => live);
    return () => {
      live = false;
    };
  }, [list, refreshToken, ready, key, loading, page]);

  const goTo = React.useCallback(
    (next: number): Promise<void> => list.turnTo(next).then(() => undefined),
    [list]
  );

  return { page, loading, error, refreshing, refreshFailed, goTo, list };
}

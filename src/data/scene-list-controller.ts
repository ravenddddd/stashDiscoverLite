/**
 * A paged scene list's controller: the PagedList plus its loading and refresh
 * flags. Hosts map those flags onto their own state.
 */
import { PagedList, type PagedListHost, type PagedPage } from "./paged-list";
import { quietRefresh } from "./quiet-refresh";

export interface SceneListStatus {
  loading: boolean;
  refreshing: boolean;
}

export interface SceneListControllerHost<Page extends PagedPage>
  extends Omit<PagedListHost<Page>, "loading"> {
  /** The host mirrors status changes into its own state. */
  onStatus?(status: SceneListStatus): void;
}

export class SceneListController<
  Page extends PagedPage,
> extends PagedList<Page> {
  private readonly statusState: SceneListStatus = {
    loading: false,
    refreshing: false,
  };
  private quietToken = 0;

  constructor(private readonly controllerHost: SceneListControllerHost<Page>) {
    super({
      ...controllerHost,
      loading: (loading) => this.reportStatus({ loading }),
    });
  }

  private reportStatus(patch: Partial<SceneListStatus>): void {
    const loadingChanged =
      patch.loading !== undefined && patch.loading !== this.statusState.loading;
    const refreshChanged =
      patch.refreshing !== undefined &&
      patch.refreshing !== this.statusState.refreshing;
    if (!loadingChanged && !refreshChanged) return;
    Object.assign(this.statusState, patch);
    this.controllerHost.onStatus?.({ ...this.statusState });
  }

  /**
   * Refresh behind the rows on screen, reporting the quiet lifecycle.
   *
   * A surface with its own failure presentation passes `onFailure`; the host's
   * default error handler answers otherwise.
   */
  refreshQuiet(
    force = true,
    onFailure?: (failure: unknown) => void
  ): Promise<boolean> {
    const token = ++this.quietToken;
    return quietRefresh(
      this,
      {
        onStart: () => this.reportStatus({ refreshing: true }),
        onFailure: (failure) =>
          onFailure ? onFailure(failure) : this.controllerHost.error(failure),
        onFinish: () => {
          if (token === this.quietToken) {
            this.reportStatus({ refreshing: false });
          }
        },
      },
      force
    );
  }

  /** A new list drops the flags the previous list's reads owned. */
  reset(options: { keepWanted?: boolean } = {}): void {
    this.quietToken += 1;
    super.reset(options);
    this.reportStatus({ refreshing: false });
  }

  /** Blocking refresh in front of the reader; the host sees the loading lifecycle. */
  refreshForeground(force: boolean): Promise<boolean> {
    return this.refresh({ force });
  }

  /**
   * The first load: the store's rows first when `quick`, then the fresh read.
   *
   * The quick paint is a local read that may fail on its own; the fresh read
   * that follows is the one whose failure is reported. That read stays quiet
   * because the loading status is already on screen, and a quick answer that
   * paints rows hands over to the refreshing status.
   */
  async coldPaint(quick: boolean): Promise<void> {
    if (quick) await this.firstPaint({ error: () => undefined });
    await this.refresh({ quiet: true, force: true });
  }
}

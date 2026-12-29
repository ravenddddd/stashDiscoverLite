/**
 * A paged scene list's controller: the PagedList plus its loading and refresh
 * flags. Hosts map those flags onto their own state.
 */
import { PagedList, type PagedListHost, type PagedPage } from "./paged-list";

export interface SceneListStatus {
  loading: boolean;
  refreshing: boolean;
}

/** The surface's policy around a cold paint. */
export interface SceneListColdPaintOptions {
  /** A quick paint failure handler; omitted uses the host error handler. */
  quickFailure?(failure: unknown): void;
  /** The fresh read's failure handler; omitted uses the host error handler. */
  onFailure?(failure: unknown): void;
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
      apply: (page, meta) => {
        if (controllerHost.apply(page, meta) === false) return;
        this.reportStatus({
          loading: false,
          refreshing: meta.quick && !meta.storedTurn,
        });
      },
      error: (failure) => this.fail(failure),
    });
  }

  private fail(failure: unknown): void {
    this.reportStatus({ loading: false, refreshing: false });
    this.controllerHost.error(failure);
  }

  private reportStatus(patch: Partial<SceneListStatus>, force = false): void {
    const loadingChanged =
      patch.loading !== undefined && patch.loading !== this.statusState.loading;
    const refreshChanged =
      patch.refreshing !== undefined &&
      patch.refreshing !== this.statusState.refreshing;
    if (!force && !loadingChanged && !refreshChanged) return;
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
    if (!this.statusState.loading) {
      this.reportStatus({ refreshing: true });
    }
    return this.refresh({
      quiet: true,
      force,
      error: (failure) => {
        if (token === this.quietToken) {
          this.reportStatus({ loading: false, refreshing: false });
        }
        if (onFailure) onFailure(failure);
        else this.controllerHost.error(failure);
      },
    }).finally(() => {
      if (token === this.quietToken) {
        this.reportStatus({ refreshing: false });
      }
    });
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
  async coldPaint(
    quick: boolean,
    options: SceneListColdPaintOptions = {}
  ): Promise<void> {
    this.reportStatus({ loading: true, refreshing: false }, true);
    if (quick) {
      // firstPaint starts its run before returning, so this is that run's
      // generation; a later one means another read took the list over.
      const paint = this.firstPaint({
        error: options.quickFailure ?? ((failure) => this.fail(failure)),
      });
      const generation = this.generation;
      try {
        await paint;
      } catch (failure) {
        this.reportStatus({ loading: false, refreshing: false });
        throw failure;
      }
      if (this.generation !== generation) return;
    }
    await this.refreshQuiet(true, options.onFailure);
  }
}

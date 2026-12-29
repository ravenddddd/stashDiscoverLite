/**
 * One paged scene list's control loop: the page on screen, the read in flight,
 * and what a click while it runs should do.
 *
 * Every surface that pages against a source answers the same questions — is
 * this read still current, does a page turn wait for the one in flight, how far
 * can a jump go, when is a list "stored whole" so a turn is a store read. The
 * injected tab wrote them first; the Discover feeds and entity pages each have
 * their own copy. This is the shared machine; the shell already draws the
 * numbers (`@/data/window-pager`), and a surface supplies only where the page
 * lives, how to read one, and where the answer goes.
 *
 * It holds no React and no feature's store: the host's callbacks do that, so a
 * controller, a zustand slice and a page layer can all use it.
 */
import {
  pagerFromWindow,
  type PagerWindow,
  type WindowNumbers,
} from "@/data/window-pager";

/** A read's window: the three numbers, plus what the read learned about the list. */
interface PagedWindow extends WindowNumbers {
  /** The stored rows cover the source's whole list. */
  whole?: boolean;
  /** The source itself said there are no more rows. */
  ended?: boolean;
}

/** What every read answers: one page and the window it is a page of. */
export interface PagedPage<Row = unknown> {
  items: readonly Row[];
  /** Rows this page answered after the read's filters. */
  count: number;
  window?: PagedWindow | null;
  /** The source said this was the end (not "the filters emptied the page"). */
  ended?: boolean;
  /** The head was re-read because the refresh interval had run out. */
  refreshed?: boolean;
}

/**
 * What the host should do with an answer.
 *
 * `rows` is false for a head check, which updates the numbers but not the
 * list on screen; `window`/`storedWhole`/`key` are the machine's state after
 * the answer, so the host can mirror them without re-deriving the rules.
 */
export interface PagedApply {
  key: string;
  rows: boolean;
  head: boolean;
  quick: boolean;
  storedTurn: boolean;
  window: PagedWindow | null;
  storedWhole: boolean;
}

/** What one paged surface must supply. */
export interface PagedListHost<Page extends PagedPage> {
  /** The read's identity: same string, same list (source, entity, filter, order). */
  signature(): string;
  /** The page the host is showing. */
  page(): number;
  /** Write a page number where the host keeps it (an address, a store). */
  setPage(page: number): void;
  /** The page size to read with. */
  perPage(): number;
  /**
   * Read one page. `quick` asks for the store's rows without refreshing them;
   * `force` is the surface's own "ask the source again" (a submitted search),
   * false for a first paint even though it bypasses a stored turn.
   */
  read(
    page: number,
    options: { quick?: boolean; force?: boolean; reset?: boolean }
  ): Promise<Page>;
  /** The read landed; store its rows and mirror the numbers. */
  apply(page: Page, state: PagedApply): boolean | undefined;
  /** A read started or finished (a surface's spinner). */
  loading(loading: boolean): void;
  /** A read failed. The surface decides whether rows stay and what it says. */
  error(failure: unknown): void;
}

interface RunOptions {
  /** Read even when the whole list is stored (a filter or sort changed). */
  force?: boolean;
  /** Start the source list over (the manual refresh resets its clock). */
  reset?: boolean;
  /** A first paint: the store's rows only, never claiming completeness. */
  quick?: boolean;
  /** A failure handler for this run only (a refresh that keeps its rows). */
  error?: (failure: unknown) => void;
  /**
   * Keep the surface's blocking spinner out of this read: a first paint and a
   * refresh keep their rows and report themselves in the status line.
   */
  quiet?: boolean;
  /** Ended-page corrections already made by the run that asked. */
  jumps?: number;
  /** A correction read: keep the click the reader made while it ran. */
  keepQueued?: boolean;
}

/** How many reruns the ended-page correction may cost before giving up. */
const MAX_ENDED_JUMPS = 2;

export class PagedList<Page extends PagedPage = PagedPage> {
  /** Counts every run; a subclass checks it to see whether its read survived. */
  protected generation = 0;
  private owner = 0;
  private queued: {
    page: number;
    resolve: (ok: boolean) => void;
  } | null = null;
  private wanted: number | null = null;
  private reading = false;
  private loadingShown = false;
  private key = "";
  private window: PagedWindow | null = null;
  private whole = false;

  constructor(private readonly host: PagedListHost<Page>) {}

  get loading(): boolean {
    return this.reading;
  }

  get storedWhole(): boolean {
    return this.whole;
  }

  get currentKey(): string {
    return this.key;
  }

  get currentWindow(): PagedWindow | null {
    return this.window;
  }

  /** The pager's numbers for the window the last read answered. */
  numbers(): PagerWindow {
    return pagerFromWindow(this.window, this.host.perPage());
  }

  totalPages(): number {
    return this.numbers().pages;
  }

  /** The pages a jump may open: what the stored rows cover whole. */
  knownPages(): number {
    const numbers = this.numbers();
    return Math.min(numbers.pages, numbers.jumpPages);
  }

  /**
   * A new list (the entity or source changed): drop the queue and everything
   * the previous reads taught the machine.
   */
  reset(options: { keepWanted?: boolean } = {}): void {
    this.invalidate();
    if (!options.keepWanted) this.wanted = null;
    this.key = "";
    this.window = null;
    this.whole = false;
  }

  /** A read in flight is no longer this list's (a source or entity switch). */
  invalidate(): void {
    this.generation += 1;
    this.resolveQueued(false);
    this.reading = false;
    this.clearLoading();
  }

  /** A page an address asked for, applied once the first read has answered. */
  requestPage(page: number | null): void {
    this.wanted = page;
  }

  /** The page the address asked for, until the first read applies it. */
  requestedPage(): number | null {
    return this.wanted;
  }

  async applyPendingPage(): Promise<void> {
    const wanted = this.wanted;
    this.wanted = null;
    if (wanted === null || wanted <= 1) return;
    const target = Math.min(wanted, this.knownPages());
    if (target > 1) await this.turnTo(target);
  }

  /** Move to a page; a page past the reach is clamped first. */
  async turnTo(page: number): Promise<boolean> {
    const next = Math.min(
      Math.max(1, Math.trunc(page) || 1),
      Math.max(1, this.totalPages())
    );
    if (next === this.host.page()) return false;
    this.host.setPage(next);
    return this.turn(next);
  }

  /** The list changed: page 1, read again (even when the list is stored). */
  async restart(
    options: { reset?: boolean; force?: boolean } = {}
  ): Promise<boolean> {
    this.host.setPage(1);
    return this.run(1, {
      force: options.force !== false,
      reset: options.reset,
    });
  }

  /**
   * Open a page explicitly (an address, an entity page), without clamping it
   * to the window a previous list left behind. The read's own window still
   * settles the page afterwards.
   */
  async open(page: number): Promise<boolean> {
    const next = Math.max(1, Math.trunc(page) || 1);
    this.host.setPage(next);
    return this.run(next, { force: true });
  }

  /** The first paint: the store's rows for the current page, no freshness. */
  async firstPaint(
    options: { error?: (failure: unknown) => void } = {}
  ): Promise<boolean> {
    return this.run(this.host.page(), {
      force: true,
      quick: true,
      quiet: true,
      error: options.error,
    });
  }

  /** Read the page on screen again; the host keeps or drops its rows. */
  async refresh(
    options: {
      error?: (failure: unknown) => void;
      quiet?: boolean;
      /** A stored turn may answer when the whole list is stored. */
      force?: boolean;
      /** Start the source list over: its stored pages and clock clear. */
      reset?: boolean;
    } = {}
  ): Promise<boolean> {
    return this.run(this.host.page(), {
      force: options.force !== false,
      quiet: options.quiet,
      error: options.error,
      reset: options.reset,
    });
  }

  /**
   * Confirm the head of the list without reading a page for it.
   *
   * Returns true when the head was re-read — the rows on screen were read
   * against a list that has since moved. A failed check is not a failed list:
   * what is on screen stands, so the error is swallowed here.
   */
  async confirmHead(): Promise<boolean> {
    if (this.reading) return false;
    const key = this.host.signature();
    const generation = this.generation;
    let data: Page;
    try {
      data = await this.host.read(1, {});
    } catch {
      return false;
    }
    if (generation !== this.generation) return false;
    if (!data.refreshed) return false;
    this.window = data.window ?? this.window;
    this.key = key;
    this.whole = data.window?.whole ?? false;
    this.host.apply(data, this.state(key, { head: true }));
    return true;
  }

  /** One queued turn: the reader clicked while another page was being read. */
  private turn(page: number): Promise<boolean> {
    if (this.reading) {
      this.resolveQueued(false);
      return new Promise<boolean>((resolve) => {
        this.queued = { page, resolve };
      });
    }
    return this.run(page, {});
  }

  private async run(page: number, options: RunOptions): Promise<boolean> {
    const key = this.host.signature();
    const storedTurn = options.force !== true && this.whole && this.key === key;
    const quick = options.quick === true;
    const generation = ++this.generation;
    this.owner = generation;
    if (options.keepQueued !== true) this.resolveQueued(false);
    this.reading = true;
    if (!options.quiet && !this.loadingShown) {
      this.loadingShown = true;
      this.host.loading(true);
    }
    let data: Page | null = null;
    let failure: unknown;
    try {
      data = await this.host.read(page, {
        quick: quick || storedTurn,
        force: options.force === true && !quick,
        reset: options.reset === true,
      });
    } catch (error) {
      failure = error;
    }
    // A newer read (or a reset) owns the list now: this answer is not the
    // surface's to paint, and the flags belong to whoever took over.
    if (generation !== this.generation) {
      if (this.owner === generation) this.finishRead();
      return false;
    }
    this.finishRead();
    if (failure !== undefined) {
      (options.error ?? this.host.error)(failure);
      // The turn that was asked for during the failed read still runs, as it
      // did when each surface owned this loop.
      await this.settle(page, false);
      return false;
    }
    if (!data) return false;
    // The stream's clock ran out, so the server answered the head whatever
    // page was asked for. The page number and the rows disagree; restart at
    // page 1 and read it again (the answer itself is discarded). A click made
    // while this read ran is kept: the correction is not a new intent.
    if (!quick && !storedTurn && page > 1 && data.refreshed === true) {
      this.host.setPage(1);
      return this.run(1, {
        force: true,
        quiet: options.quiet,
        error: options.error,
        jumps: options.jumps,
        keepQueued: true,
      });
    }
    this.learn(data, key, { quick, storedTurn });
    this.host.apply(data, this.state(key, { quick, storedTurn }));
    // A page past the rows: the source says the list ends here, or the read
    // is past the reach of a whole list (an exact count cannot have rows
    // beyond it), so go to where the last rows are instead of walking back
    // one page at a time.
    const last = pagerFromWindow(
      data.window ?? { matched: data.count, reach: data.count },
      this.host.perPage()
    ).pages;
    if (
      !quick &&
      data.items.length === 0 &&
      last < page &&
      (data.ended || data.window?.ended === true || data.window?.whole === true)
    ) {
      const jumps = options.jumps ?? 0;
      if (jumps < MAX_ENDED_JUMPS) {
        return this.run(last, {
          force: true,
          quick,
          quiet: options.quiet,
          error: options.error,
          jumps: jumps + 1,
          keepQueued: true,
        });
      }
    }
    await this.settle(page, true);
    return true;
  }

  /** Clamp the visible page to what the read answered, then run what was clicked. */
  private async settle(page: number, ok: boolean): Promise<void> {
    const pages = this.totalPages();
    if (this.host.page() > pages) this.host.setPage(pages);
    const next = this.queued;
    this.queued = null;
    if (!next) return;
    if (next.page !== page && next.page <= pages) {
      // A correction (the refreshed head) may have moved the visible number;
      // the click's own page is what it asked for. Its run settles it.
      this.host.setPage(next.page);
      const result = await this.turn(next.page);
      next.resolve(result);
      return;
    }
    next.resolve(ok && next.page === page);
  }

  private resolveQueued(ok: boolean): void {
    const pending = this.queued;
    this.queued = null;
    pending?.resolve(ok);
  }

  private finishRead(): void {
    this.reading = false;
    this.clearLoading();
  }

  private clearLoading(): void {
    if (!this.loadingShown) return;
    this.loadingShown = false;
    this.host.loading(false);
  }

  /**
   * What a read taught the machine. A stored turn and a quick paint only seed
   * the pager; a fresh read replaces it, and only it can claim the list is
   * stored whole.
   */
  private learn(
    data: Page,
    key: string,
    flags: { quick: boolean; storedTurn: boolean }
  ): void {
    if (flags.storedTurn) return;
    if (!flags.quick || !this.window) {
      this.window = data.window ?? null;
      this.key = key;
    }
    this.whole = !flags.quick && data.window?.whole === true;
  }

  private state(
    key: string,
    flags: { head?: boolean; quick?: boolean; storedTurn?: boolean }
  ): PagedApply {
    return {
      key,
      rows: flags.head !== true,
      head: flags.head === true,
      quick: flags.quick === true,
      storedTurn: flags.storedTurn === true,
      window: this.window,
      storedWhole: this.whole,
    };
  }
}

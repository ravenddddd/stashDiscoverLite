/**
 * The paged list's control loop: the page, the read in flight, and the turns
 * a reader asked for while it ran.
 */
import { describe, expect, it, vi } from "vitest";
import {
  PagedList,
  type PagedApply,
  type PagedListHost,
  type PagedPage,
} from "@/data/paged-list";

function page(overrides: Partial<PagedPage> = {}): PagedPage {
  return {
    items: [{ id: 1 }],
    count: 1,
    window: { matched: 1, reach: 1 },
    ...overrides,
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function fixture(perPage = 40) {
  let currentPage = 1;
  let signature = "sig";
  const reads: Array<{ page: number; quick?: boolean }> = [];
  const applies: PagedApply[] = [];
  const setPage = vi.fn((next: number) => {
    currentPage = next;
  });
  const loading = vi.fn();
  const error = vi.fn();
  let respond: (page: number) => Promise<PagedPage> = async () => page();

  const host: PagedListHost<PagedPage> = {
    signature: () => signature,
    page: () => currentPage,
    setPage,
    perPage: () => perPage,
    read: async (readPage, options) => {
      reads.push({ page: readPage, quick: options.quick });
      return respond(readPage);
    },
    apply: (_page, state) => {
      applies.push(state);
      return true;
    },
    loading,
    error,
  };
  return {
    list: new PagedList(host),
    reads,
    applies,
    setPage,
    loading,
    error,
    page: () => currentPage,
    setSignature: (next: string) => {
      signature = next;
    },
    respond: (next: (page: number) => Promise<PagedPage>) => {
      respond = next;
    },
  };
}

describe("turning a page", () => {
  it("clamps a turn to the pages the read answered", async () => {
    const f = fixture();
    f.respond(async () => page({ window: { matched: 100, reach: 100 } }));
    await f.list.restart();
    expect(f.list.totalPages()).toBe(3);

    await f.list.turnTo(9);

    expect(f.reads.map((read) => read.page)).toEqual([1, 3]);
  });

  it("goes to the reach of a whole list when the page is past it", async () => {
    const f = fixture();
    f.respond(async () =>
      page({ window: { matched: 120, reach: 120, whole: true } })
    );
    await f.list.restart();
    f.respond(async (readPage) =>
      readPage === 3
        ? page({
            items: [],
            window: { matched: 80, reach: 80, whole: true },
          })
        : page({ window: { matched: 80, reach: 80, whole: true } })
    );
    await f.list.turnTo(3);

    // The empty page was past the whole list's reach; page 2 is read.
    expect(f.reads.map((read) => read.page)).toEqual([1, 3, 2]);
    expect(f.page()).toBe(2);
  });

  it("does not re-read the page it is already on", async () => {
    const f = fixture();
    f.respond(async () => page({ window: { matched: 100, reach: 100 } }));
    await f.list.restart();
    const before = f.reads.length;

    expect(await f.list.turnTo(1)).toBe(false);
    expect(f.reads).toHaveLength(before);
  });

  it("runs a click made while a read is in flight after that read", async () => {
    const f = fixture();
    const window = { matched: 200, reach: 200 };
    f.respond(async () => page({ window }));
    await f.list.restart();

    const second = deferred<PagedPage>();
    f.respond((readPage) =>
      readPage === 2 ? second.promise : Promise.resolve(page({ window }))
    );
    const read2 = f.list.turnTo(2);
    const read3 = f.list.turnTo(3);
    second.resolve(page({ window }));
    await Promise.all([read2, read3]);

    expect(f.reads.map((read) => read.page)).toEqual([1, 2, 3]);
  });

  it("drops a read whose list was reset underneath it", async () => {
    const f = fixture();
    f.respond(async () => page());
    await f.list.restart();
    const applies = f.applies.length;

    const open = deferred<PagedPage>();
    f.respond(() => open.promise);
    const read = f.list.turnTo(2);
    f.list.invalidate();
    open.resolve(page({ items: [{ id: 9 }] }));
    await read;

    expect(f.applies).toHaveLength(applies);
    expect(f.list.loading).toBe(false);
  });

  it("resolves a queued turn only after its page is read", async () => {
    const f = fixture();
    const window = { matched: 200, reach: 200 };
    f.respond(async () => page({ window }));
    await f.list.restart();

    const second = deferred<PagedPage>();
    f.respond((readPage) =>
      readPage === 2 ? second.promise : Promise.resolve(page({ window }))
    );
    const read2 = f.list.turnTo(2);
    let settled = false;
    const read3 = f.list.turnTo(3).then((value) => {
      settled = true;
      return value;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    second.resolve(page({ window }));
    await Promise.all([read2, read3]);
    expect(settled).toBe(true);
  });

  it("clears loading when a quiet read supersedes a blocking one", async () => {
    const f = fixture();
    const window = { matched: 200, reach: 200 };
    f.respond(async () => page({ window }));
    await f.list.restart();
    f.loading.mockClear();

    const gate = deferred<PagedPage>();
    f.respond(() => gate.promise);
    const blocking = f.list.refresh();
    const quiet = f.list.refresh({ quiet: true, force: true });
    gate.resolve(page({ window }));
    await Promise.all([blocking, quiet]);

    expect(f.loading).toHaveBeenLastCalledWith(false);
    expect(f.list.loading).toBe(false);
  });
});

describe("opening and correcting a page", () => {
  it("opens a page without clamping it to the old window", async () => {
    const f = fixture();
    f.respond(async () => page({ window: { matched: 80, reach: 80 } }));
    await f.list.restart();
    const before = f.reads.length;

    await f.list.open(5);

    // The read asked for page 5; only its own window settles the number.
    expect(f.reads[before]?.page).toBe(5);
    expect(f.page()).toBe(2);
  });

  it("restarts at page 1 when the server re-read the head", async () => {
    const f = fixture();
    const window = { matched: 120, reach: 120 };
    f.respond(async () => page({ window }));
    await f.list.restart();
    f.respond(async (readPage) =>
      readPage === 2 ? page({ refreshed: true, window }) : page({ window })
    );

    await f.list.turnTo(2);

    // The page-2 answer was the head; it is discarded and page 1 is read.
    expect(f.reads.map((read) => read.page)).toEqual([1, 2, 1]);
    expect(f.page()).toBe(1);
  });

  it("keeps the click made while a refreshed read ran", async () => {
    const f = fixture();
    const window = { matched: 120, reach: 120 };
    f.respond(async () => page({ window }));
    await f.list.restart();

    const second = deferred<PagedPage>();
    f.respond((readPage) =>
      readPage === 2 ? second.promise : Promise.resolve(page({ window }))
    );
    const read2 = f.list.turnTo(2);
    const read3 = f.list.turnTo(3);
    second.resolve(page({ refreshed: true, window }));
    await Promise.all([read2, read3]);

    // Corrected to page 1, then the queued click still lands on page 3.
    expect(f.reads.map((read) => read.page)).toEqual([1, 2, 1, 3]);
    expect(f.page()).toBe(3);
  });

  it("does not correct a refreshed answer to page 1 itself", async () => {
    const f = fixture();
    f.respond(async () =>
      page({ refreshed: true, window: { matched: 40, reach: 40 } })
    );

    await f.list.refresh();

    expect(f.reads.map((read) => read.page)).toEqual([1]);
    expect(f.applies).toHaveLength(1);
  });
});

describe("what a read teaches the pager", () => {
  it("seeds the window from a first paint without claiming the list whole", async () => {
    const f = fixture();
    f.respond(async () =>
      page({ window: { matched: 100, reach: 100, whole: true } })
    );

    await f.list.firstPaint();

    expect(f.reads[0]?.quick).toBe(true);
    expect(f.applies[0]).toMatchObject({
      quick: true,
      storedTurn: false,
      storedWhole: false,
    });
    expect(f.list.storedWhole).toBe(false);
    expect(f.list.totalPages()).toBe(3);
  });

  it("answers a turn from the store once the list is stored whole", async () => {
    const f = fixture();
    const window = { matched: 100, reach: 100, whole: true };
    f.respond(async () => page({ window }));
    await f.list.restart();
    expect(f.list.storedWhole).toBe(true);

    await f.list.turnTo(2);

    expect(f.reads[1]).toEqual({ page: 2, quick: true });
    expect(f.applies[1]).toMatchObject({ storedTurn: true, storedWhole: true });
  });

  it("forces a fresh read when the list restarts", async () => {
    const f = fixture();
    const window = { matched: 100, reach: 100, whole: true };
    f.respond(async () => page({ window }));
    await f.list.restart();

    await f.list.restart();

    expect(f.reads[1]?.quick).toBe(false);
    expect(f.applies[1]).toMatchObject({ storedTurn: false });
  });

  it("goes to the last rows when a page comes back empty at the end", async () => {
    const f = fixture();
    let calls = 0;
    f.respond(async (readPage) => {
      calls += 1;
      if (calls === 1) return page({ window: { matched: 80, reach: 80 } });
      if (readPage === 1) return page({ window: { matched: 40, reach: 40 } });
      return page({
        items: [],
        count: 0,
        ended: true,
        window: { matched: 0, reach: 40 },
      });
    });
    await f.list.restart();

    await f.list.turnTo(2);

    // The read of page 2 proved the end; the pane lands on page 1 instead of
    // walking back one page per op.
    expect(f.reads.map((read) => read.page)).toEqual([1, 2, 1]);
  });
});

describe("the head and a wanted page", () => {
  it("refreshes the numbers the head moved without painting rows", async () => {
    const f = fixture();
    f.respond(async () => page({ window: { matched: 40, reach: 40 } }));
    await f.list.restart();
    f.respond(async () =>
      page({
        refreshed: true,
        window: { matched: 80, reach: 80, whole: true },
      })
    );

    expect(await f.list.confirmHead()).toBe(true);

    expect(f.applies[1]).toMatchObject({
      head: true,
      rows: false,
      storedWhole: true,
    });
    expect(f.list.totalPages()).toBe(2);
  });

  it("clamps a page the address wanted to the pages the store covers", async () => {
    const f = fixture();
    f.respond(async () => page({ window: { matched: 200, reach: 200 } }));
    await f.list.restart();
    f.list.requestPage(9);

    await f.list.applyPendingPage();

    expect(f.reads[1]?.page).toBe(5);
  });

  it("keeps a wanted page across a reset only when asked", () => {
    const f = fixture();

    f.list.requestPage(5);
    f.list.reset({ keepWanted: true });
    expect(f.list.requestedPage()).toBe(5);

    f.list.reset();
    expect(f.list.requestedPage()).toBeNull();
  });
});

describe("a failed read", () => {
  it("still runs the turn that was asked for while it ran", async () => {
    const f = fixture();
    const window = { matched: 200, reach: 200 };
    f.respond(async () => page({ window }));
    await f.list.restart();

    const failing = deferred<PagedPage>();
    f.respond((readPage) =>
      readPage === 2 ? failing.promise : Promise.resolve(page({ window }))
    );
    const read2 = f.list.turnTo(2);
    const read3 = f.list.turnTo(3);
    failing.reject(new Error("source down"));
    await Promise.all([read2, read3]);

    expect(f.error).toHaveBeenCalledTimes(1);
    expect(f.reads.map((read) => read.page)).toEqual([1, 2, 3]);
  });

  it("lets a refresh keep its own failure handling", async () => {
    const f = fixture();
    f.respond(async () => {
      throw new Error("source down");
    });
    const ownError = vi.fn();

    expect(await f.list.refresh({ error: ownError })).toBe(false);
    expect(ownError).toHaveBeenCalledTimes(1);
    expect(f.error).not.toHaveBeenCalled();
    expect(f.list.loading).toBe(false);
  });
});

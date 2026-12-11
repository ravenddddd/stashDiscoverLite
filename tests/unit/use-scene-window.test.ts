// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { PagedPage } from "@/data/paged-list";
import type { SceneWindowSource } from "@/data/scene-window";
import { useSceneWindow } from "@/ui/scene-list/use-scene-window";

interface Page extends PagedPage {
  label: string;
}

function page(label: string): Page {
  return {
    items: [],
    count: 3,
    window: { matched: 30, reach: 30, whole: true, ended: false },
    label,
  };
}

function source(
  read: (wanted: number) => Promise<Page>
): SceneWindowSource<Page> {
  return {
    read: (wanted) => read(wanted),
  };
}

describe("useSceneWindow", () => {
  it("opens the requested page and keeps the answer", async () => {
    const read = vi.fn((wanted: number) => Promise.resolve(page(`p${wanted}`)));
    const { result } = renderHook(() =>
      useSceneWindow<Page>({
        ready: () => true,
        signature: () => "list",
        requestedPage: () => 2,
        setPage: () => undefined,
        perPage: () => 10,
        source: () => source(read),
        errorText: (failure) => String(failure),
      })
    );
    await waitFor(() => expect(result.current.page?.label).toBe("p2"));
    expect(read).toHaveBeenCalledWith(2);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("turns a page through the machine and writes the surface's page", async () => {
    const writes: number[] = [];
    const read = vi.fn((wanted: number) => Promise.resolve(page(`p${wanted}`)));
    const { result } = renderHook(() =>
      useSceneWindow<Page>({
        ready: () => true,
        signature: () => "list",
        requestedPage: () => 1,
        setPage: (next) => writes.push(next),
        perPage: () => 10,
        source: () => source(read),
        errorText: (failure) => String(failure),
      })
    );
    await waitFor(() => expect(result.current.page?.label).toBe("p1"));
    await result.current.goTo(3);
    expect(writes).toContain(3);
    await waitFor(() => expect(result.current.page?.label).toBe("p3"));
  });

  it("says why a read failed and drops the rows", async () => {
    const { result } = renderHook(() =>
      useSceneWindow<Page>({
        ready: () => true,
        signature: () => "list",
        requestedPage: () => 1,
        setPage: () => undefined,
        perPage: () => 10,
        source: () => source(() => Promise.reject(new Error("boom"))),
        errorText: (failure) => (failure as Error).message,
      })
    );
    await waitFor(() => expect(result.current.error).toBe("boom"));
    expect(result.current.page).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("paints the store first and reads the source behind it", async () => {
    const reads: Array<{ quick: boolean; force: boolean }> = [];
    const source: SceneWindowSource<Page> = {
      read: (wanted, options) => {
        reads.push({
          quick: options?.quick === true,
          force: options?.force === true,
        });
        return Promise.resolve(page(`p${wanted}`));
      },
    };
    const { result } = renderHook(() =>
      useSceneWindow<Page>({
        ready: () => true,
        signature: () => "list",
        requestedPage: () => 1,
        setPage: () => undefined,
        perPage: () => 10,
        source: () => source,
        errorText: (failure) => String(failure),
        quickPaint: true,
      })
    );
    await waitFor(() => expect(result.current.page?.label).toBe("p1"));
    expect(reads[0]).toEqual({ quick: true, force: false });
    expect(reads[1]).toEqual({ quick: false, force: true });
    await waitFor(() => expect(result.current.refreshing).toBe(false));
    expect(result.current.refreshFailed).toBe(false);
  });

  it("keeps the painted rows when the background read fails", async () => {
    let calls = 0;
    const refreshError = vi.fn();
    const source: SceneWindowSource<Page> = {
      read: (wanted) => {
        calls += 1;
        return calls === 1
          ? Promise.resolve(page(`p${wanted}`))
          : Promise.reject(new Error("down"));
      },
    };
    const { result } = renderHook(() =>
      useSceneWindow<Page>({
        ready: () => true,
        signature: () => "list",
        requestedPage: () => 1,
        setPage: () => undefined,
        perPage: () => 10,
        source: () => source,
        errorText: (failure) => String(failure),
        quickPaint: true,
        refreshError,
      })
    );
    await waitFor(() => expect(result.current.refreshFailed).toBe(true));
    expect(result.current.page?.label).toBe("p1");
    expect(result.current.error).toBeNull();
    expect(refreshError).toHaveBeenCalledTimes(1);
  });

  it("drops a cold-start chain when the list changes under it", async () => {
    let resolveFirst!: (value: Page) => void;
    const first = new Promise<Page>((settle) => {
      resolveFirst = settle;
    });
    const reads: Array<{ quick: boolean; force: boolean }> = [];
    const src: SceneWindowSource<Page> = {
      read: (_wanted, options) => {
        reads.push({
          quick: options?.quick === true,
          force: options?.force === true,
        });
        return reads.length === 1 ? first : Promise.resolve(page("b"));
      },
    };
    const props = (signature: string) => ({
      ready: () => true,
      signature: () => signature,
      requestedPage: () => 1,
      setPage: () => undefined,
      perPage: () => 10,
      source: () => src,
      errorText: (failure: unknown) => String(failure),
      quickPaint: true,
    });
    const { result, rerender } = renderHook(
      (next: ReturnType<typeof props>) => useSceneWindow<Page>(next),
      { initialProps: props("a") }
    );

    // The first cold paint is in flight; the list changes before it lands.
    rerender(props("b"));
    resolveFirst(page("a"));
    await waitFor(() => expect(result.current.page?.label).toBe("b"));
    await waitFor(() => expect(result.current.refreshing).toBe(false));

    // The stale chain did not force a second read of the new window; only
    // the new round did, and its spinner ended with it.
    expect(reads.filter((read) => read.force)).toHaveLength(1);
  });

  it("waits for the surface's readiness before the first read", async () => {
    const read = vi.fn((wanted: number) => Promise.resolve(page(`p${wanted}`)));
    let ready = false;
    const { result, rerender } = renderHook(() =>
      useSceneWindow<Page>({
        ready: () => ready,
        signature: () => "list",
        requestedPage: () => 1,
        setPage: () => undefined,
        perPage: () => 10,
        source: () => source(read),
        errorText: (failure) => String(failure),
      })
    );
    expect(read).not.toHaveBeenCalled();
    ready = true;
    rerender();
    await waitFor(() => expect(result.current.page?.label).toBe("p1"));
    expect(read).toHaveBeenCalledTimes(1);
  });
});

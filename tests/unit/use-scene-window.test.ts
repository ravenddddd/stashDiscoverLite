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

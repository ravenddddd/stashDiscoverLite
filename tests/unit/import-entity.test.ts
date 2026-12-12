// @vitest-environment jsdom
/**
 * The quick import button: what each backend answer turns into.
 *
 * The backend op owns finding, linking and creating; the button only words
 * the result and tells the page to re-read. These pin the three outcomes and
 * the two failure shapes (a warning, a thrown error).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  importEntity: vi.fn(),
  toast: vi.fn(),
  forgetPerformerLink: vi.fn(),
  forgetStudioLink: vi.fn(),
  forgetTagLink: vi.fn(),
  invalidateLocalMemos: vi.fn(),
}));

vi.mock("@/api/entity-import", () => ({
  importEntity: (...args: unknown[]) => api.importEntity(...args),
}));
vi.mock("@/features/core/context", () => ({
  pageActions: () => ({ toast: (...args: unknown[]) => api.toast(...args) }),
}));
vi.mock("@/data/performer-links", () => ({
  forgetPerformerLink: (...args: unknown[]) => api.forgetPerformerLink(...args),
}));
vi.mock("@/data/studio-links", () => ({
  forgetStudioLink: (...args: unknown[]) => api.forgetStudioLink(...args),
}));
vi.mock("@/data/tag-links", () => ({
  forgetTagLink: (...args: unknown[]) => api.forgetTagLink(...args),
}));
vi.mock("@/features/core/data/source", () => ({
  invalidateLocalMemos: (...args: unknown[]) =>
    api.invalidateLocalMemos(...args),
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ImportEntityButton } from "@/features/entities/import-entity";
import { installReactDom } from "./helpers/react-dom";

beforeEach(() => {
  installReactDom();
  api.importEntity.mockReset();
  api.toast.mockReset();
  api.forgetPerformerLink.mockReset();
  api.forgetStudioLink.mockReset();
  api.forgetTagLink.mockReset();
  api.invalidateLocalMemos.mockReset();
});

afterEach(() => {
  cleanup();
});

function mount(kind: "performer" | "studio" | "tag") {
  const onImported = vi.fn();
  const view = render(
    React.createElement(ImportEntityButton, {
      kind,
      endpoint: "https://box.test/graphql",
      stashId: "box-1",
      name: "Alice",
      onImported,
    })
  );
  fireEvent.click(view.container.querySelector("button") as HTMLElement);
  return { onImported, view };
}

describe("ImportEntityButton", () => {
  it("reports a created record and refreshes the page", async () => {
    api.importEntity.mockResolvedValue({
      id: "9",
      created: true,
      linked: false,
      warnings: [],
    });
    const { onImported } = mount("studio");

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("9"));
    expect(api.importEntity).toHaveBeenCalledWith(
      "studio",
      "https://box.test/graphql",
      "box-1",
      "Alice"
    );
    expect(api.forgetStudioLink).toHaveBeenCalledWith(
      "https://box.test/graphql",
      "box-1"
    );
    // The linked-performer memo belongs to the performer resolution path.
    expect(api.invalidateLocalMemos).not.toHaveBeenCalled();
    expect(api.toast).toHaveBeenCalledWith("Imported into Stash");
  });

  it("words an already-linked record as already there", async () => {
    api.importEntity.mockResolvedValue({
      id: "9",
      created: false,
      linked: false,
      warnings: [],
    });
    const { onImported } = mount("tag");

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("9"));
    expect(api.toast).toHaveBeenCalledWith("Already in Stash");
  });

  it("treats a name match linked to the source as imported", async () => {
    api.importEntity.mockResolvedValue({
      id: "9",
      created: false,
      linked: true,
      warnings: [],
    });
    const { onImported } = mount("performer");

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("9"));
    expect(api.invalidateLocalMemos).toHaveBeenCalledTimes(1);
    expect(api.toast).toHaveBeenCalledWith("Imported into Stash");
  });

  it("words a refused match as a warning and keeps the page as it was", async () => {
    api.importEntity.mockResolvedValue({
      id: null,
      created: false,
      linked: false,
      warnings: [
        {
          kind: "performer",
          name: "Alice",
          reason: "ambiguous_name",
          other: "",
        },
      ],
    });
    const { onImported } = mount("performer");

    await waitFor(() => expect(api.toast).toHaveBeenCalled());
    const [text, options] = api.toast.mock.calls[0] ?? [];
    expect(String(text)).toContain("Alice");
    expect(options).toEqual({ variant: "warning" });
    expect(onImported).not.toHaveBeenCalled();
    expect(api.forgetPerformerLink).not.toHaveBeenCalled();
    expect(api.invalidateLocalMemos).not.toHaveBeenCalled();
  });

  it("shows a thrown error", async () => {
    api.importEntity.mockRejectedValue(new Error("source is unavailable"));
    mount("studio");

    await waitFor(() =>
      expect(api.toast).toHaveBeenCalledWith("source is unavailable", {
        variant: "danger",
      })
    );
  });
});

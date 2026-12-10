/**
 * The source profile reads.
 *
 * An empty answer is "the source has no such entity"; a source that could not
 * be read rejects, because an outage must not look like a missing entity.
 */
import { describe, expect, it, vi } from "vitest";

const runPluginOp = vi.fn();
vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => runPluginOp(...args),
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    runPluginOp(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
}));

import {
  boxPerformerProfile,
  boxStudioProfile,
  boxTagProfile,
} from "@/api/box-profiles";

describe("source profiles", () => {
  it("answers null when the source has no record", async () => {
    runPluginOp.mockResolvedValue({ performer: null });
    await expect(
      boxPerformerProfile("https://box.test/graphql", "p1")
    ).resolves.toBeNull();
  });

  it("rejects when the source could not be read", async () => {
    runPluginOp.mockResolvedValue({ performer: null, error: "source down" });
    await expect(
      boxPerformerProfile("https://box.test/graphql", "p1")
    ).rejects.toThrow("source down");
  });

  it("keeps a cached record when the source also reports an error", async () => {
    runPluginOp.mockResolvedValue({
      studio: { id: "s1", name: "Studio" },
      error: "blocked",
    });
    await expect(
      boxStudioProfile("https://box.test/graphql", "s1")
    ).resolves.toEqual({ id: "s1", name: "Studio" });
  });

  it("passes the tag's answer through", async () => {
    runPluginOp.mockResolvedValue({ tag: { id: "t1" } });
    await expect(
      boxTagProfile("https://box.test/graphql", "t1")
    ).resolves.toEqual({ id: "t1" });
  });
});

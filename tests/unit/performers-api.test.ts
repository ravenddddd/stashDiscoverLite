/**
 * The performers page's backend requests.
 *
 * `performers.scenes` takes the scene filter as criteria, built by the
 * caller; these tests pin that the op passes it through.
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

import { performerScenes } from "@/api/performers";

function payload(): Record<string, unknown> {
  return (
    runPluginOp.mock.calls[0]?.[0] as { payload: Record<string, unknown> }
  ).payload;
}

describe("performerScenes", () => {
  it("sends the caller's criteria through", async () => {
    runPluginOp.mockResolvedValue({ count: 0, scenes: [] });
    const criteria = {
      released: { value: ["released", "upcoming"], modifier: "INCLUDES" },
      scene_state: { value: ["wanted"], modifier: "INCLUDES" },
    };
    await performerScenes({
      endpoint: "https://javstash.org/graphql",
      performerId: "p1",
      criteria,
      limit: 0,
    });
    const sent = payload();
    expect(sent.criteria).toEqual(criteria);
    expect(sent.performer_id).toBe("p1");
  });

  it("defaults to an empty criteria dict", async () => {
    runPluginOp.mockResolvedValue({ count: 0, scenes: [] });
    await performerScenes({
      endpoint: "https://javstash.org/graphql",
      performerId: "p1",
    });
    expect(payload().criteria).toEqual({});
  });
});

/**
 * The performers page's backend requests.
 *
 * `performers.scenes` takes the scene filter as criteria now, built by the
 * caller; these tests pin that the op passes it through and sends none of the
 * retired request flags.
 */
import { describe, expect, it, vi } from "vitest";

const runPluginOp = vi.fn();
vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => runPluginOp(...args),
}));

import { performerScenes } from "@/api/performers";

function payload(): Record<string, unknown> {
  return (
    runPluginOp.mock.calls[0]?.[0] as { payload: Record<string, unknown> }
  ).payload;
}

describe("performerScenes", () => {
  it("sends the caller's criteria and none of the retired flags", async () => {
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
    // The retired request flags are not sent any more.
    expect(sent).not.toHaveProperty("include_upcoming");
    expect(sent).not.toHaveProperty("only_wanted");
    expect(sent).not.toHaveProperty("exclude_wanted");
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

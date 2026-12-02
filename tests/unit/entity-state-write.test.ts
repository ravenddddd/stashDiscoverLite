// @vitest-environment jsdom
/**
 * The entity-state store's write contract: the click lands immediately, and
 * the returned promise settles once Stash has (or has answered) the value.
 * The injected tab waits on it before re-reading an entity it just restored.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  writeState: vi.fn(),
  fetchState: vi.fn(),
  fetchStates: vi.fn(),
  entityStateKey: (kind: string, id: string) => `${kind}:${id}`,
}));

vi.mock("@/features/entity/entity-state-api", () => ({
  entityStateKey: api.entityStateKey,
  writeState: api.writeState,
  fetchState: api.fetchState,
  fetchStates: api.fetchStates,
}));

import {
  entityStateOf,
  setEntityState,
} from "@/features/entity/entity-state-store";

function deferred(): {
  promise: Promise<void>;
  resolve(): void;
  reject(): void;
} {
  let resolve!: () => void;
  let reject!: () => void;
  const promise = new Promise<void>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  sessionStorage.clear();
  api.writeState.mockReset();
  api.fetchState.mockReset();
  api.fetchStates.mockReset();
  api.fetchStates.mockResolvedValue([]);
});

describe("setEntityState", () => {
  it("lands the click now and resolves after Stash answers", async () => {
    const write = deferred();
    api.writeState.mockReturnValue(write.promise);

    const pending = setEntityState("performer", "12", "subscribed");

    // The store already shows the click.
    expect(entityStateOf("performer", "12")).toBe("subscribed");
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    write.resolve();
    await pending;
    expect(settled).toBe(true);
    expect(api.writeState).toHaveBeenCalledWith(
      "performer",
      "12",
      "subscribed"
    );
  });

  it("answers a failed write with the server's truth, then resolves", async () => {
    const write = deferred();
    api.writeState.mockReturnValue(write.promise);
    api.fetchState.mockResolvedValue("ignored");

    const pending = setEntityState("performer", "12", "subscribed");
    write.reject();
    await pending;

    // The optimistic value is replaced by what the server says.
    expect(api.fetchState).toHaveBeenCalledWith("performer", "12");
    expect(entityStateOf("performer", "12")).toBe("ignored");
  });
});

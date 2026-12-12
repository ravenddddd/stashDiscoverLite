import { describe, expect, it } from "vitest";
import { createLinkLookup } from "@/data/link-queue";

/** A batch answer we resolve by hand, to hold a request in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("createLinkLookup", () => {
  it("does not cache an answer asked for before a forget", async () => {
    let calls = 0;
    const batches: Array<ReturnType<typeof deferred<Map<string, string>>>> = [];
    const links = createLinkLookup<string>(() => {
      calls += 1;
      const batch = deferred<Map<string, string>>();
      batches.push(batch);
      return batch.promise;
    });

    const first = links.lookup("https://box.example/graphql", ["p1"]);
    // Let the queue flush and start the request before forgetting the key.
    await new Promise((resolve) => setTimeout(resolve, 0));
    links.forget("https://box.example/graphql", "p1");
    batches[0]?.resolve(new Map([["p1", "1"]]));

    // The in-flight answer predates the import: the caller gets a miss and
    // nothing is cached.
    await expect(first).resolves.toEqual(new Map());

    const second = links.lookup("https://box.example/graphql", ["p1"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(2);
    batches[1]?.resolve(new Map([["p1", "1"]]));
    await expect(second).resolves.toEqual(new Map([["p1", "1"]]));
  });

  it("drops a queued lookup when the key is forgotten", async () => {
    let calls = 0;
    const links = createLinkLookup<string>(async () => {
      calls += 1;
      return new Map([["p1", "1"]]);
    });

    const first = links.lookup("https://box.example/graphql", ["p1"]);
    // The lookup is still queued here; forget must answer it and let the next
    // call ask again.
    links.forget("https://box.example/graphql", "p1");
    await expect(first).resolves.toEqual(new Map());

    const second = links.lookup("https://box.example/graphql", ["p1"]);
    await expect(second).resolves.toEqual(new Map([["p1", "1"]]));
    expect(calls).toBe(1);
  });
});

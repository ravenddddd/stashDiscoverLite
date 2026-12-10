import { afterEach, describe, expect, it, vi } from "vitest";
import { callGQL } from "@/api/stash";

function stubFetch(result: unknown) {
  const mock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => result,
  });
  vi.stubGlobal("fetch", mock);
  vi.stubGlobal("document", { baseURI: "http://stash.local/" });
  return mock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("callGQL", () => {
  it("posts the query and its variables to the SPA's GraphQL endpoint", async () => {
    const mock = stubFetch({ data: { ok: true } });

    await expect(callGQL("query{ x }", { id: "1" })).resolves.toEqual({
      ok: true,
    });

    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://stash.local/graphql");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      query: "query{ x }",
      variables: { id: "1" },
    });
  });

  it("omits variables when there are none", async () => {
    const mock = stubFetch({ data: null });
    await callGQL("query{ x }");
    const [, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ query: "query{ x }" });
  });

  it("throws the server's GraphQL errors", async () => {
    stubFetch({ errors: [{ message: "nope" }] });
    await expect(callGQL("query{ x }")).rejects.toThrow("nope");
  });

  it("does not mistake an empty error list for a failure", async () => {
    stubFetch({ data: { ok: true }, errors: [] });
    await expect(callGQL("query{ x }")).resolves.toEqual({ ok: true });
  });

  it("names an HTTP failure instead of choking on its body", async () => {
    const mock = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError("not JSON");
      },
    });
    vi.stubGlobal("fetch", mock);
    vi.stubGlobal("document", { baseURI: "http://stash.local/" });
    await expect(callGQL("query{ x }")).rejects.toThrow("HTTP 502");
  });
});

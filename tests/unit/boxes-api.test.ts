import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callBoxGQL } from "../../src/api/boxes";
import { BOX_TIMEOUT_MS } from "../../src/lib/http";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function response(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => {
      if (typeof body === "string") throw new SyntaxError("not json");
      return body;
    },
  };
}

function stubFetch(...results: unknown[]) {
  const mock = vi.fn();
  for (const result of results) {
    mock.mockResolvedValueOnce(result);
  }
  vi.stubGlobal("fetch", mock);
  return mock;
}

describe("callBoxGQL", () => {
  it("sends the key and returns the data", async () => {
    const mock = stubFetch(response(200, { data: { ok: true } }));

    await expect(
      callBoxGQL("https://ok.example/graphql", "secret", "query{ x }")
    ).resolves.toEqual({ ok: true });

    const [, init] = mock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).ApiKey).toBe("secret");
  });

  it("classifies 401 and 403 as auth failures", async () => {
    stubFetch(response(401, {}));
    await expect(
      callBoxGQL("https://auth.example/graphql", "", "q")
    ).rejects.toMatchObject({ sdrKind: "auth", message: "HTTP 401" });
  });

  it("classifies other statuses as rejected", async () => {
    stubFetch(response(500, {}));
    await expect(
      callBoxGQL("https://err.example/graphql", "", "q")
    ).rejects.toMatchObject({ sdrKind: "blocked", message: "HTTP 500" });
  });

  it("classifies GraphQL errors", async () => {
    stubFetch(response(200, { errors: [{ message: "bad" }] }));
    await expect(
      callBoxGQL("https://gql.example/graphql", "", "q")
    ).rejects.toMatchObject({ sdrKind: "graphql" });
  });

  it("classifies a non-JSON body", async () => {
    stubFetch(response(200, "not json"));
    await expect(
      callBoxGQL("https://parse.example/graphql", "", "q")
    ).rejects.toMatchObject({ sdrKind: "parse" });
  });

  it("classifies a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("connection reset"))
    );
    await expect(
      callBoxGQL("https://net.example/graphql", "", "q")
    ).rejects.toMatchObject({ sdrKind: "network" });
  });

  it("refuses a Retry-After it will not wait for", async () => {
    stubFetch(response(429, {}, { "Retry-After": "999999" }));
    await expect(
      callBoxGQL("https://long.example/graphql", "", "q")
    ).rejects.toMatchObject({ sdrKind: "ratelimit" });
  });

  it("retries a 429 once the backoff has passed", async () => {
    const mock = stubFetch(
      response(429, {}),
      response(200, { data: { ok: true } })
    );

    const call = callBoxGQL("https://backoff.example/graphql", "", "q");
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(call).resolves.toEqual({ ok: true });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("times out a request that never answers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => {
              reject(
                Object.assign(new Error("aborted"), { name: "AbortError" })
              );
            });
          })
      )
    );

    const call = callBoxGQL("https://hang.example/graphql", "", "q");
    const settled = expect(call).rejects.toMatchObject({ sdrKind: "timeout" });
    await vi.advanceTimersByTimeAsync(BOX_TIMEOUT_MS);
    await settled;
  });
});

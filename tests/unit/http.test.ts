import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sdrError } from "../../src/lib/errors";
import {
  BOX_BACKOFF_BASE,
  BOX_PENALTY_MS,
  RETRY_AFTER_CAP,
  boxGateTake,
  boxHostOf,
  boxPenalize,
  createRateLimiter,
  parseRetryAfter,
  retryWaitFor,
  sleepMs,
} from "../../src/lib/http";

const NOW = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("parseRetryAfter", () => {
  it("reads seconds", () => {
    expect(parseRetryAfter("120")).toBe(120_000);
    expect(parseRetryAfter("0")).toBe(0);
  });

  it("reads an HTTP date", () => {
    const at = new Date(NOW + 5_000).toUTCString();
    expect(parseRetryAfter(at)).toBe(5_000);
  });

  it("returns null for nothing and for nonsense", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("")).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
  });
});

describe("boxHostOf", () => {
  it("returns the host with its port", () => {
    expect(boxHostOf("https://stashdb.org/graphql")).toBe("stashdb.org");
    expect(boxHostOf("http://host:9117/api")).toBe("host:9117");
  });

  it("falls back to the string for an invalid URL", () => {
    expect(boxHostOf("not a url")).toBe("not a url");
    expect(boxHostOf("")).toBe("");
  });
});

describe("sleepMs", () => {
  it("resolves after the delay", async () => {
    let done = false;
    const promise = sleepMs(500).then(() => {
      done = true;
    });
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(done).toBe(true);
  });
});

describe("retryWaitFor", () => {
  const ctx = { attempt: 0, deadline: NOW + 10_000 };

  it("does not retry anything but a rate limit", () => {
    expect(retryWaitFor(sdrError("timeout"), ctx)).toBeNull();
    expect(retryWaitFor(new Error("plain"), ctx)).toBeNull();
    expect(retryWaitFor(null, ctx)).toBeNull();
  });

  it("gives up after the allowed attempts", () => {
    expect(
      retryWaitFor(sdrError("ratelimit"), {
        attempt: 2,
        deadline: NOW + 10_000,
      })
    ).toBeNull();
  });

  it("gives up when the deadline has passed", () => {
    expect(
      retryWaitFor(sdrError("ratelimit"), { attempt: 0, deadline: NOW })
    ).toBeNull();
  });

  it("refuses a Retry-After longer than the cap", () => {
    const error = sdrError("ratelimit");
    error.retryAfterMs = RETRY_AFTER_CAP + 1;
    expect(retryWaitFor(error, ctx)).toBeNull();
  });

  it("honours Retry-After when it is reasonable", () => {
    const error = sdrError("ratelimit");
    error.retryAfterMs = 3_000;
    expect(retryWaitFor(error, ctx)).toBe(3_000);
  });

  it("backs off exponentially without Retry-After", () => {
    expect(retryWaitFor(sdrError("ratelimit"), ctx)).toBe(BOX_BACKOFF_BASE);
    expect(
      retryWaitFor(sdrError("ratelimit"), {
        attempt: 1,
        deadline: NOW + 10_000,
      })
    ).toBe(BOX_BACKOFF_BASE * 2);
  });

  it("does not wait past the deadline", () => {
    expect(
      retryWaitFor(sdrError("ratelimit"), {
        attempt: 0,
        deadline: NOW + BOX_BACKOFF_BASE - 1,
      })
    ).toBeNull();
  });
});

describe("the per-source gate", () => {
  it("does not delay a source that has not been penalised", () => {
    expect(boxGateTake("https://fresh.example/graphql")).toBe(0);
  });

  it("adds the penalty gap after a 429, and only for a while", () => {
    const endpoint = "https://limited.example/graphql";

    // The gate measures from the last dispatch, so there has to be one.
    expect(boxGateTake(endpoint)).toBe(0);
    boxPenalize(endpoint);

    expect(boxGateTake(endpoint)).toBe(1_000);

    // While the penalty lasts, every next dispatch keeps the gap; once it has
    // expired, the source is free again.
    vi.advanceTimersByTime(BOX_PENALTY_MS);
    expect(boxGateTake(endpoint)).toBe(0);
  });
});

describe("createRateLimiter", () => {
  it("keeps the configured number of tasks in flight", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started: string[] = [];
    const limiter = createRateLimiter(1, 0);

    const first = limiter.submit(async () => {
      started.push("a");
      await gate;
      return "a";
    });
    const second = limiter.submit(async () => {
      started.push("b");
      return "b";
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a"]);

    release();
    await expect(first).resolves.toBe("a");
    await expect(second).resolves.toBe("b");
    expect(started).toEqual(["a", "b"]);
  });

  it("waits the minimum interval between dispatches", async () => {
    const started: number[] = [];
    const limiter = createRateLimiter(1, 300);

    const first = limiter.submit(async () => {
      started.push(Date.now());
    });
    const second = limiter.submit(async () => {
      started.push(Date.now());
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([NOW]);

    await vi.advanceTimersByTimeAsync(300);
    await Promise.all([first, second]);
    expect(started).toEqual([NOW, NOW + 300]);
  });
});

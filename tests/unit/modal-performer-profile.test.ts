import { beforeEach, describe, expect, it, vi } from "vitest";

const callBoxGQL = vi.fn();
vi.mock("@/api/boxes", () => ({
  callBoxGQL: (...args: unknown[]) => callBoxGQL(...args),
  boxRateLimiter: {
    submit: (run: () => Promise<unknown>) => run(),
  },
}));

import { fetchPerformerProfile } from "@/features/modal/performer-profile";

const box = { endpoint: "https://stashdb.org/graphql", api_key: "key" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("fetchPerformerProfile", () => {
  it("derives the age from the birth date and passes the country through", async () => {
    const born = new Date();
    born.setFullYear(born.getFullYear() - 30);
    // A month of margin keeps the age off a birthday boundary in any timezone.
    born.setMonth(born.getMonth() - 1);
    callBoxGQL.mockResolvedValue({
      findPerformer: {
        birth_date: born.toISOString().slice(0, 10),
        country: "JP",
      },
    });

    await expect(fetchPerformerProfile(box, "p1")).resolves.toEqual({
      age: "30",
      country: "JP",
    });
    expect(callBoxGQL).toHaveBeenCalledWith(
      box.endpoint,
      "key",
      expect.stringContaining("findPerformer"),
      { id: "p1" }
    );
  });

  it("returns empty badges when the source fails", async () => {
    callBoxGQL.mockRejectedValue(new Error("boom"));
    await expect(fetchPerformerProfile(box, "p1")).resolves.toEqual({
      age: "",
      country: "",
    });
  });

  it("returns empty badges when the box knows nothing", async () => {
    callBoxGQL.mockResolvedValue({ findPerformer: null });
    await expect(fetchPerformerProfile(box, "p1")).resolves.toEqual({
      age: "",
      country: "",
    });
  });
});

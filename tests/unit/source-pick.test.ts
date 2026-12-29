// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { setSourcePick, sourcePick, useSourcePick } from "@/stores/source-pick";

afterEach(() => {
  setSourcePick("");
});

describe("the browser's source pick", () => {
  it("round-trips an endpoint", () => {
    expect(sourcePick()).toBe("");
    setSourcePick("https://stashdb.org/graphql");
    expect(sourcePick()).toBe("https://stashdb.org/graphql");
  });

  it("clears back to the settings' order", () => {
    setSourcePick("https://stashdb.org/graphql");
    setSourcePick("");
    expect(sourcePick()).toBe("");
    expect(
      JSON.parse(localStorage.getItem("SDL:sourcePick") ?? "{}")
    ).toMatchObject({ state: { endpoint: "" } });
  });

  it("notifies subscribers only when the pick changes", () => {
    const seen: string[] = [];
    const stop = useSourcePick.subscribe((state) => {
      seen.push(state.endpoint);
    });

    setSourcePick("https://stashdb.org/graphql");
    setSourcePick("https://stashdb.org/graphql");
    stop();

    expect(seen).toEqual(["https://stashdb.org/graphql"]);
  });

  it("follows a pick changed in another tab", () => {
    localStorage.setItem(
      "SDL:sourcePick",
      JSON.stringify({
        state: { endpoint: "https://javstash.org/graphql" },
        version: 0,
      })
    );
    window.dispatchEvent(
      new StorageEvent("storage", { key: "SDL:sourcePick" })
    );
    expect(sourcePick()).toBe("https://javstash.org/graphql");
  });
});

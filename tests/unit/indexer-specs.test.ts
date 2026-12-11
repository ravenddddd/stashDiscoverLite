import { describe, expect, it } from "vitest";
import {
  INDEXER_IDS,
  INDEXER_SPECS,
  indexerKeys,
  indexerSpec,
  indexerSpecStrict,
} from "@/config/indexers";

describe("the indexer descriptor table", () => {
  it("lists the three providers in the order the select offers", () => {
    expect(INDEXER_IDS).toEqual(["jackett", "prowlarr", "torznab"]);
    expect(INDEXER_SPECS.map((spec) => spec.name)).toEqual([
      "Jackett",
      "Prowlarr",
      "Torznab",
    ]);
  });

  it("gives each provider its own URL and key", () => {
    expect(indexerKeys("jackett")).toEqual({
      url: "jackettUrl",
      key: "jackettApiKey",
    });
    expect(indexerKeys("prowlarr")).toEqual({
      url: "prowlarrUrl",
      key: "prowlarrApiKey",
    });
    expect(indexerKeys("torznab")).toEqual({
      url: "torznabUrl",
      key: "torznabApiKey",
    });
  });

  it("says which keys are required and which providers have sites", () => {
    expect(indexerSpec("jackett")?.keyRequired).toBe(true);
    expect(indexerSpec("prowlarr")?.keyRequired).toBe(false);
    expect(indexerSpec("torznab")?.keyRequired).toBe(false);
    expect(indexerSpec("prowlarr")?.hasSites).toBe(true);
    expect(indexerSpec("torznab")?.hasSites).toBe(false);
  });

  it("reads an absent id as Jackett and rejects an unknown one", () => {
    // An unset type is the pre-Prowlarr default, as on the backend.
    expect(indexerSpecStrict("").id).toBe("jackett");
    expect(indexerKeys("")).toEqual({
      url: "jackettUrl",
      key: "jackettApiKey",
    });
    // A present but unknown id is an error, not a silent Jackett.
    expect(indexerSpec("nzbget")).toBeUndefined();
    expect(() => indexerSpecStrict("nzbget")).toThrow(/unknown indexer/);
  });
});

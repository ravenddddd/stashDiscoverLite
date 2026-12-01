import { describe, expect, it } from "vitest";
import {
  INDEXER_IDS,
  INDEXER_SPECS,
  indexerKeys,
  indexerName,
  indexerSpec,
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

  it("reads an unknown id as unknown and the name keeps the id", () => {
    expect(indexerSpec("nzbget")).toBeUndefined();
    expect(indexerName("nzbget")).toBe("nzbget");
    // An unknown id falls back to Jackett only where a pair is unavoidable.
    expect(indexerKeys("nzbget")).toEqual({
      url: "jackettUrl",
      key: "jackettApiKey",
    });
  });
});

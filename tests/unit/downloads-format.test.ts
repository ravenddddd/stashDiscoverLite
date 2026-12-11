/**
 * How a downloads row's indexer chip reads.
 *
 * A direct push records the manager that answered the search, so the chip can
 * name it the way the Whisparr queue names its own indexers; a row without
 * that record shows the indexer name exactly as stored.
 */
import { describe, expect, it } from "vitest";
import { indexerLabel } from "@/features/downloads/format";

describe("indexerLabel", () => {
  it("names the manager behind a direct push", () => {
    expect(
      indexerLabel({ indexer: "The Pirate Bay", indexer_type: "prowlarr" })
    ).toBe("The Pirate Bay (Prowlarr)");
  });

  it("leaves a name that already carries its manager alone", () => {
    // Whisparr's queue names the indexer "… (Prowlarr)"; the row has no
    // separate type to add.
    expect(indexerLabel({ indexer: "The Pirate Bay (Prowlarr)" })).toBe(
      "The Pirate Bay (Prowlarr)"
    );
  });

  it("reads an empty indexer as no chip", () => {
    expect(indexerLabel({ indexer: "" })).toBe("");
  });
});

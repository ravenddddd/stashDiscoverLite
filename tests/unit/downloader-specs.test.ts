import { describe, expect, it } from "vitest";
import {
  DOWNLOADER_IDS,
  DOWNLOADER_SPECS,
  downloaderKeys,
  downloaderName,
  downloaderSpec,
} from "@/config/downloaders";

describe("the downloader descriptor table", () => {
  it("lists the two providers in the order the select offers", () => {
    expect(DOWNLOADER_IDS).toEqual(["qbittorrent", "transmission"]);
    expect(DOWNLOADER_SPECS.map((spec) => spec.name)).toEqual([
      "qBittorrent",
      "Transmission",
    ]);
  });

  it("gives each provider its own keys", () => {
    expect(downloaderKeys("qbittorrent")).toMatchObject({
      url: "qbittorrentUrl",
      user: "qbittorrentUsername",
      pass: "qbittorrentPassword",
    });
    expect(downloaderKeys("transmission")).toMatchObject({
      url: "transmissionUrl",
      user: "transmissionUsername",
      pass: "transmissionPassword",
    });
    expect(downloaderKeys("deluge")).toBeUndefined();
  });

  it("says how each provider places, labels and reports", () => {
    expect(downloaderSpec("qbittorrent")?.location).toBe("category");
    expect(downloaderSpec("transmission")?.location).toBe("directory");
    expect(downloaderSpec("qbittorrent")?.labelField).toBe("tags");
    expect(downloaderSpec("transmission")?.labelField).toBe("labels");
    expect(downloaderSpec("qbittorrent")?.caps.firstLast).toBe(true);
    expect(downloaderSpec("transmission")?.caps.firstLast).toBe(false);
    expect(downloaderSpec("qbittorrent")?.caps.listDirectory).toBe(true);
    expect(downloaderSpec("transmission")?.caps.listDirectory).toBe(false);
    expect(downloaderSpec("qbittorrent")?.claimsByTag).toBe(true);
    expect(downloaderSpec("transmission")?.claimsByTag).toBe(false);
  });

  it("reads a stopped state the way each client names it", () => {
    expect(downloaderSpec("qbittorrent")?.stopped("pausedUP")).toBe(true);
    expect(downloaderSpec("qbittorrent")?.stopped("stoppedDL")).toBe(true);
    expect(downloaderSpec("qbittorrent")?.stopped("uploading")).toBe(false);
    expect(downloaderSpec("transmission")?.stopped("0")).toBe(true);
    expect(downloaderSpec("transmission")?.stopped("6")).toBe(false);
  });

  it("reads an unknown id as unknown", () => {
    expect(downloaderSpec("deluge")).toBeUndefined();
    expect(downloaderName("deluge")).toBe("deluge");
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  readDownloadParams,
  sceneDownloadsPath,
  writeDownloadParams,
} from "@/features/downloads/address";

describe("the downloads address", () => {
  beforeEach(() => {
    window.history.replaceState(
      null,
      "",
      "/plugins/stashDiscoverLite/downloads"
    );
  });

  it("defaults to no filters, date desc, page 1 and 40 per page", () => {
    expect(readDownloadParams("")).toEqual({
      q: "",
      source: "",
      downloader: "",
      statuses: [],
      sort: "date",
      dir: "desc",
      page: 1,
      per: DEFAULT_PAGE_SIZE,
    });
  });

  it("reads every parameter", () => {
    expect(
      readDownloadParams(
        "?q=ABC&source=https%3A%2F%2Fbox.test%2Fgraphql&downloader=whisparr&status=attention,error&sort=title&dir=desc&page=2&per=20"
      )
    ).toEqual({
      q: "ABC",
      source: "https://box.test/graphql",
      downloader: "whisparr",
      statuses: ["attention", "error"],
      sort: "title",
      dir: "desc",
      page: 2,
      per: 20,
    });
  });

  it("drops unknown groups and values", () => {
    expect(
      readDownloadParams(
        "?status=nope,error&sort=nope&dir=sideways&page=0&per=abc"
      )
    ).toMatchObject({
      statuses: ["error"],
      sort: "date",
      dir: "desc",
      page: 1,
      per: DEFAULT_PAGE_SIZE,
    });
  });

  it("caps the page size at the backend's slice", () => {
    expect(readDownloadParams("?per=5000").per).toBe(MAX_PAGE_SIZE);
  });

  it("narrows the downloads page to one scene by source and id", () => {
    expect(sceneDownloadsPath("https://box.test/graphql", "scene-1")).toBe(
      "/plugins/stashDiscoverLite/downloads?source=https%3A%2F%2Fbox.test%2Fgraphql&q=scene-1"
    );
  });

  it("writes non-defaults and removes the rest", () => {
    writeDownloadParams({
      q: "",
      source: "https://box.test/graphql",
      downloader: "qbittorrent",
      statuses: ["attention"],
      sort: "date",
      dir: "desc",
      page: 1,
      per: 20,
    });
    expect(window.location.search).toBe(
      "?source=https%3A%2F%2Fbox.test%2Fgraphql&downloader=qbittorrent&status=attention&per=20"
    );
    writeDownloadParams({
      q: "",
      source: "",
      downloader: "",
      statuses: [],
      sort: "date",
      dir: "desc",
      page: 1,
      per: DEFAULT_PAGE_SIZE,
    });
    expect(window.location.search).toBe("");
  });
});

/**
 * The thin API wrappers: the op names and payloads the backend depends on.
 *
 * Each wrapper is one call with a fixed op name and a snake_case payload; a
 * rename on either side would otherwise only show up as a live failure. These
 * tests stand in for the backend's own op contract.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  storeOp: vi.fn(),
  runPluginOp: vi.fn(),
  callGQL: vi.fn(),
}));

vi.mock("@/api/plugin-op", () => ({
  storeOp: (...args: unknown[]) => mocks.storeOp(...args),
  runPluginOp: (...args: unknown[]) => mocks.runPluginOp(...args),
}));
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => mocks.callGQL(...args),
}));

import { PLUGIN_ID } from "@/constants";
import {
  catalogEntities,
  catalogLatest,
  catalogScene,
  catalogScenes,
  catalogSearch,
  catalogStream,
  refreshBoxScene,
} from "@/api/catalog";
import { decisionClear, decisionSet, decisionsList } from "@/api/decisions";
import { downloaderCategories, downloaderCheck } from "@/api/downloader";
import { importEntity } from "@/api/entity-import";
import { probeDownloadPath } from "@/api/path-probe";
import { whisparrAct, whisparrCheck, whisparrPush } from "@/api/whisparr";
import {
  runPluginTask,
  scanScope,
  syncStatus,
  waitPluginTask,
} from "@/api/tasks";
import {
  linkedPerformers,
  performerList,
  performerRow,
} from "@/api/performers";
import {
  actOnDownload,
  clearDownload,
  downloadsForScenes,
  downloadsPage,
  listFiles,
  pickFile,
  refreshRow,
  startImport,
} from "@/api/downloads";
import { readImageStats, readMediaStats, readRequestStats } from "@/api/stats";
import { scraperCheck, scraperRules } from "@/api/scrapers";
import {
  clearDatabase,
  readDatabaseStats,
  runDatabaseMaintenance,
} from "@/api/database";

function storeCall(index = 0): [string, Record<string, unknown> | undefined] {
  return mocks.storeOp.mock.calls[index] as [
    string,
    Record<string, unknown> | undefined,
  ];
}

function opCall(index = 0): Record<string, unknown> {
  return mocks.runPluginOp.mock.calls[index]?.[0] as Record<string, unknown>;
}

beforeEach(() => {
  mocks.storeOp.mockReset();
  mocks.runPluginOp.mockReset();
  mocks.callGQL.mockReset();
  mocks.storeOp.mockResolvedValue({});
  mocks.runPluginOp.mockResolvedValue({});
  mocks.callGQL.mockResolvedValue({});
});

describe("catalog wrappers", () => {
  it("maps the scene query's flags and ids", async () => {
    await catalogScenes({
      endpoint: "https://box.test/graphql",
      performer: "p1",
      subscribedOnly: true,
      missingOnly: false,
      limit: 40,
      quick: true,
    });
    const [op, payload] = storeCall();
    expect(op).toBe("catalog.scenes");
    expect(payload).toMatchObject({
      endpoint: "https://box.test/graphql",
      performer: "p1",
      subscribed_only: true,
      missing_only: false,
      quick: true,
      limit: 40,
    });
  });

  it("maps a stream read and its owned entity", async () => {
    await catalogStream({
      endpoint: "https://box.test/graphql",
      stream: "entity:tag:t1",
      reset: true,
      ownedEntity: { kind: "tag", boxIds: ["t1", "t2"] },
    });
    const [op, payload] = storeCall();
    expect(op).toBe("catalog.stream");
    expect(payload).toMatchObject({
      stream: "entity:tag:t1",
      reset: true,
      owned_entity: { kind: "tag", box_ids: ["t1", "t2"] },
    });
  });

  it("sends the latest and search reads", async () => {
    await catalogLatest({ endpoint: "e", stream: "latest" });
    await catalogSearch({ endpoint: "e", q: "term", refresh: true });
    expect(storeCall(0)).toEqual([
      "catalog.latest",
      { endpoint: "e", stream: "latest" },
    ]);
    expect(storeCall(1)).toEqual([
      "catalog.search",
      expect.objectContaining({ endpoint: "e", q: "term", refresh: true }),
    ]);
  });

  it("unwraps the scene and refresh answers", async () => {
    mocks.storeOp.mockResolvedValueOnce({ scene: { id: "s1" } });
    await expect(catalogScene("e", "s1")).resolves.toEqual({ id: "s1" });
    mocks.storeOp.mockResolvedValueOnce({ scene: null });
    await expect(catalogScene("e", "s2")).resolves.toBeNull();
    mocks.storeOp.mockResolvedValueOnce({ scene: { id: "s3" } });
    await expect(
      refreshBoxScene({ endpoint: "e", sceneId: "s3" })
    ).resolves.toEqual({ id: "s3" });
    expect(storeCall(2)).toEqual([
      "box.refresh_scene",
      { endpoint: "e", scene_id: "s3" },
    ]);
  });

  it("keeps the picker's scope while defaulting q and limit", async () => {
    await catalogEntities({
      endpoint: "e",
      kind: "performers",
      scope: { studio: "s1" },
    });
    const [op, payload] = storeCall();
    expect(op).toBe("catalog.entities");
    expect(payload).toMatchObject({
      studio: "s1",
      endpoint: "e",
      kind: "performers",
      q: "",
      limit: 200,
    });
  });
});

describe("decision wrappers", () => {
  it("sends the list, set and clear payloads", async () => {
    await decisionsList();
    await decisionsList("hidden");
    await decisionSet("wanted", "e", "s1");
    await decisionClear("hidden", "e", "s2");
    expect(storeCall(0)).toEqual(["decisions.list", {}]);
    expect(storeCall(1)).toEqual(["decisions.list", { kind: "hidden" }]);
    expect(storeCall(2)).toEqual([
      "decisions.set",
      { kind: "wanted", endpoint: "e", scene_id: "s1" },
    ]);
    expect(storeCall(3)).toEqual([
      "decisions.clear",
      { kind: "hidden", endpoint: "e", scene_id: "s2" },
    ]);
  });

  it("answers an empty list when the store does not", async () => {
    await expect(decisionsList()).resolves.toEqual([]);
  });
});

describe("downloader and import wrappers", () => {
  it("sends the connection test with the selected type", async () => {
    await downloaderCheck({
      type: "transmission",
      url: "http://t:9091",
      username: "u",
      password: "p",
    });
    expect(opCall()).toEqual({
      mode: "test_downloader",
      type: "transmission",
      url: "http://t:9091",
      username: "u",
      password: "p",
      auth_mode: undefined,
      token: undefined,
      timeout: undefined,
    });
  });

  it("reads categories for the named provider", async () => {
    await downloaderCategories();
    await downloaderCategories("transmission");
    expect(storeCall(0)).toEqual(["downloader.categories", { provider: "" }]);
    expect(storeCall(1)).toEqual([
      "downloader.categories",
      { provider: "transmission" },
    ]);
  });

  it("imports an entity through the store", async () => {
    await importEntity("tag", "e", "t1", "Name");
    expect(storeCall()).toEqual([
      "entity.import",
      { kind: "tag", endpoint: "e", stash_id: "t1", name: "Name" },
    ]);
  });

  it("probes a download path with optional overrides", async () => {
    await probeDownloadPath("/data");
    await probeDownloadPath("/data", { skipTest: true, downloaderPath: "/dl" });
    expect(opCall(0)).toEqual({ mode: "path_probe", stash_path: "/data" });
    expect(opCall(1)).toEqual({
      mode: "path_probe",
      stash_path: "/data",
      skip_test: true,
      downloader_path: "/dl",
    });
  });
});

describe("Whisparr wrappers", () => {
  it("sends the check with its roots as JSON", async () => {
    await whisparrCheck({
      url: "http://w:6969",
      apiKey: "k",
      qualityProfileId: "4",
      roots: [{ root: "/media", stashPath: "/media" }],
    });
    expect(opCall()).toMatchObject({
      mode: "test_whisparr",
      url: "http://w:6969",
      api_key: "k",
      quality_profile_id: "4",
      roots: JSON.stringify([{ root: "/media", stashPath: "/media" }]),
    });
  });

  it("sends the connection-only and download-only flags", async () => {
    await whisparrCheck({
      url: "http://w:6969",
      apiKey: "k",
      qualityProfileId: "",
      roots: [],
      connectionOnly: true,
    });
    expect(opCall(0)).toMatchObject({
      mode: "test_whisparr",
      connection_only: true,
    });
    await whisparrCheck({
      url: "http://w:6969",
      apiKey: "k",
      qualityProfileId: "4",
      roots: [{ root: "/media", stashPath: "" }],
      downloadOnly: true,
    });
    expect(opCall(1)).toMatchObject({
      mode: "test_whisparr",
      download_only: true,
    });
  });

  it("adds the push overrides only when given", async () => {
    await whisparrPush({ endpoint: "e", sceneId: "s1", title: "T", code: "C" });
    expect(opCall(0)).toEqual({
      mode: "push_whisparr",
      endpoint: "e",
      scene_id: "s1",
      title: "T",
      code: "C",
    });
    await whisparrPush({
      endpoint: "e",
      sceneId: "s1",
      title: "T",
      code: "C",
      overrides: {
        root: "/media",
        stashPath: "/media",
        qualityProfileId: "4",
        movieTags: ["a"],
        groupId: "g1",
        groupName: "G",
        tagIds: ["t1"],
      },
    });
    expect(opCall(1)).toMatchObject({
      root: "/media",
      movie_tags: JSON.stringify(["a"]),
      tag_ids: JSON.stringify(["t1"]),
    });
  });

  it("sends an action and its file flag", async () => {
    await whisparrAct("e:s1", "remove");
    await whisparrAct("e:s1", "remove", { files: true });
    expect(opCall(0)).toEqual({
      mode: "whisparr_action",
      scene_key: "e:s1",
      action: "remove",
    });
    expect(opCall(1)).toMatchObject({ files: true });
  });
});

describe("task wrappers", () => {
  it("reads the sync status from the store", async () => {
    await syncStatus();
    expect(storeCall()).toEqual(["sync.status", {}]);
  });

  it("queues a plugin task through Stash", async () => {
    mocks.callGQL.mockResolvedValueOnce({ runPluginTask: "job-1" });
    await expect(runPluginTask("Sync", { scope: "x" })).resolves.toBe("job-1");
    expect(mocks.callGQL.mock.calls[0]).toEqual([
      expect.stringContaining("runPluginTask"),
      { id: PLUGIN_ID, t: "Sync", m: { scope: "x" } },
    ]);
  });

  it("reads a finished job and a job Stash already forgot", async () => {
    mocks.callGQL.mockResolvedValueOnce({ findJob: { status: "FINISHED" } });
    await expect(waitPluginTask("job-1")).resolves.toEqual({
      outcome: "finished",
      error: "",
    });
    mocks.callGQL.mockResolvedValueOnce({ findJob: null });
    await expect(waitPluginTask("job-2")).resolves.toEqual({
      outcome: "lost",
      error: "",
    });
  });

  it("builds a sorted, unique scan scope", () => {
    expect(scanScope("e", "tag", ["b", "a", "b"])).toBe("entity:e|tag|a,b");
  });
});

describe("performer wrappers", () => {
  it("sends the link read with and without endpoints", async () => {
    await linkedPerformers();
    await linkedPerformers(["e"]);
    expect(storeCall(0)).toEqual(["performers.linked", {}]);
    expect(storeCall(1)).toEqual(["performers.linked", { endpoints: ["e"] }]);
  });

  it("maps a list query", async () => {
    await performerList({ endpoint: "e", mode: "hot", limit: 20 });
    expect(storeCall()).toEqual([
      "performers.list",
      expect.objectContaining({ endpoint: "e", mode: "hot", limit: 20 }),
    ]);
  });

  it("unwraps one row for a deep link", async () => {
    mocks.storeOp.mockResolvedValueOnce({ performers: [{ id: "p1" }] });
    await expect(performerRow("e", "p1")).resolves.toEqual({ id: "p1" });
    mocks.storeOp.mockResolvedValueOnce({ performers: [] });
    await expect(performerRow("e", "p2")).resolves.toBeNull();
  });
});

describe("download ledger wrappers", () => {
  it("reads rows by key, or every row without keys", async () => {
    await downloadsForScenes();
    await downloadsForScenes(["e:s1"]);
    expect(storeCall(0)).toEqual(["downloads.list", {}]);
    expect(storeCall(1)).toEqual(["downloads.list", { scene_keys: ["e:s1"] }]);
  });

  it("sends the page query's defaults and result", async () => {
    mocks.storeOp.mockResolvedValueOnce({
      downloads: [{ scene_key: "e:s1" }],
      total: 1,
      downloaders: ["qbittorrent"],
    });
    const page = await downloadsPage({});
    expect(storeCall()).toEqual([
      "downloads.list",
      {
        q: "",
        source: "",
        downloader: "",
        status: [],
        sort: "date",
        dir: "desc",
        page: 1,
        per: 40,
      },
    ]);
    expect(page).toEqual({
      rows: [{ scene_key: "e:s1" }],
      total: 1,
      downloaders: ["qbittorrent"],
    });
  });

  it("sends the row actions", async () => {
    await clearDownload("e:s1");
    await startImport("e:s1");
    await actOnDownload("e:s1", "pause", true);
    await pickFile("e:s1", "a.mp4");
    await refreshRow("e:s1", { metadata: true, generate: false });
    expect(storeCall(0)).toEqual(["downloads.clear", { scene_key: "e:s1" }]);
    expect(storeCall(1)).toEqual([
      "downloads.import_now",
      { scene_key: "e:s1" },
    ]);
    expect(opCall()).toEqual({
      mode: "download_action",
      scene_key: "e:s1",
      action: "pause",
      delete_files: true,
    });
    expect(storeCall(2)).toEqual([
      "downloads.pick_file",
      { scene_key: "e:s1", path: "a.mp4" },
    ]);
    expect(storeCall(3)).toEqual([
      "downloads.refresh",
      { scene_key: "e:s1", metadata: true, generate: false },
    ]);
  });

  it("answers an empty file list and error when the store has none", async () => {
    await expect(listFiles("e:s1")).resolves.toEqual({
      files: [],
      error: "",
    });
  });
});

describe("statistics wrappers", () => {
  it("sends each range and budget", async () => {
    await readRequestStats();
    await readRequestStats({ from: 1, to: 2 });
    await readImageStats(64);
    await readMediaStats(16, 32);
    expect(storeCall(0)).toEqual(["stats.box", {}]);
    expect(storeCall(1)).toEqual(["stats.box", { from: 1, to: 2 }]);
    expect(storeCall(2)).toEqual(["stats.images", { budget_mb: 64 }]);
    expect(storeCall(3)).toEqual([
      "stats.media",
      { shots_budget_mb: 16, trailers_budget_mb: 32 },
    ]);
  });

  it("answers null when the backend cannot", async () => {
    mocks.storeOp.mockResolvedValueOnce(null);
    await expect(readImageStats(64)).resolves.toBeNull();
    mocks.storeOp.mockRejectedValueOnce(new Error("down"));
    await expect(readRequestStats()).resolves.toBeNull();
  });
});

describe("scraper and database wrappers", () => {
  it("reads the rules and checks hosts", async () => {
    await scraperRules();
    await scraperCheck();
    await scraperCheck(["pics.test"]);
    expect(storeCall(0)).toEqual(["scrapers.list", {}]);
    expect(storeCall(1)).toEqual(["scrapers.check", {}]);
    expect(storeCall(2)).toEqual(["scrapers.check", { hosts: ["pics.test"] }]);
  });

  it("reads the database and sends its actions", async () => {
    await readDatabaseStats();
    await runDatabaseMaintenance("vacuum");
    await clearDatabase({ what: "catalog", endpoint: "e", confirm: "RESET" });
    expect(storeCall(0)).toEqual(["db.stats", {}]);
    expect(storeCall(1)).toEqual(["db.maintenance", { action: "vacuum" }]);
    expect(storeCall(2)).toEqual([
      "db.clear",
      { what: "catalog", endpoint: "e", confirm: "RESET" },
    ]);
  });

  it("forces a database health check when asked", async () => {
    await readDatabaseStats(true);
    expect(storeCall(0)).toEqual(["db.stats", { force: true }]);
  });
});

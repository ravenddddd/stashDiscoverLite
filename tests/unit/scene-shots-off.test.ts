import { beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const runOp = vi.hoisted(() => vi.fn());

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve(settings.current),
  readPluginSettingsOrEmpty: () => Promise.resolve(settings.current),
  settingFlag: (value: unknown, fallback = false) => {
    if (typeof value === "boolean") return value;
    const text = String(value ?? "")
      .trim()
      .toLowerCase();
    return text ? text === "true" || text === "1" : fallback;
  },
}));

vi.mock("@/api/plugin-op", () => ({
  runPluginOp: (...args: unknown[]) => runOp(...args),
  storeOp: (op: string, payload?: Record<string, unknown>) =>
    runOp(
      payload === undefined
        ? { mode: "store", op }
        : { mode: "store", op, payload }
    ),
}));

vi.mock("@/api/stash", () => ({ callGQL: vi.fn() }));

import { sceneShots } from "@/api/media";

beforeEach(() => {
  settings.current = {};
  runOp.mockClear();
});

describe("sceneShots and the media switch", () => {
  it("answers off without a plugin call", async () => {
    settings.current = { mediaScope: "off" };

    const result = await sceneShots("endpoint", "scene");

    expect(result.status).toBe("off");
    expect(result.urls).toEqual([]);
    expect(runOp).not.toHaveBeenCalled();
  });

  it("asks only for the trailer when trailers are the enabled side", async () => {
    settings.current = { mediaScope: "trailers" };
    runOp.mockResolvedValue({
      status: "none",
      urls: [],
      trailer: "https://cc3001.dmm.co.jp/p.mp4",
      fetched_at: 1,
      cached: false,
    });

    const result = await sceneShots("endpoint", "scene");

    expect(runOp).toHaveBeenCalledWith(
      expect.objectContaining({ op: "shots.fetch" })
    );
    expect(result.urls).toEqual([]);
    expect(result.trailer).toBe("https://cc3001.dmm.co.jp/p.mp4");
  });

  it("asks the backend when media is on", async () => {
    runOp.mockResolvedValue({
      status: "ok",
      urls: ["https://pics.dmm.co.jp/a.jpg"],
      fetched_at: 1,
      cached: false,
    });

    const result = await sceneShots("endpoint", "scene");

    expect(result.status).toBe("ok");
    expect(runOp).toHaveBeenCalledWith(
      expect.objectContaining({ op: "shots.fetch" })
    );
  });

  it("passes a manual link with the fetch request", async () => {
    runOp.mockResolvedValue({
      status: "ok",
      urls: [],
      fetched_at: 1,
      cached: false,
    });

    await sceneShots(
      "endpoint",
      "scene",
      true,
      " https://www.data18.com/scenes/12345 "
    );

    expect(runOp).toHaveBeenCalledWith(
      expect.objectContaining({
        op: "shots.fetch",
        payload: expect.objectContaining({
          force: true,
          link: "https://www.data18.com/scenes/12345",
        }),
      })
    );
  });
});

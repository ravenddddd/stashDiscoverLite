// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { setLocale, t } from "@/lib/i18n";

const check = vi.hoisted(() => vi.fn());
vi.mock("@/api/whisparr", () => ({ whisparrCheck: check }));

const callGQL = vi.hoisted(() => vi.fn());
vi.mock("@/api/stash", () => ({ callGQL }));

import { WhisparrPushChoice } from "@/features/dialog/actions/whisparr-choice";

const SETTINGS = {
  whisparrUrl: "http://whisparr.test:6969",
  whisparrApiKey: "k",
  whisparrEnabled: true,
  whisparrQualityProfileId: "1",
  whisparrRoots: JSON.stringify([
    { root: "/stash/archived", stashPath: "/data/Downloads/archived" },
    { root: "/stash/incoming", stashPath: "/data/Downloads/incoming" },
  ]),
  whisparrMovieTagIds: JSON.stringify(["3"]),
  whisparrGroupId: "g1",
  whisparrGroupName: "JAV",
  whisparrTagIds: JSON.stringify(["11", "12"]),
};

const OK = {
  state: "ok",
  version: "3.6.6",
  quality_profiles: [
    { id: 1, name: "HD" },
    { id: 2, name: "4K" },
  ],
  root_folders: [],
  tags: [
    { id: 3, label: "stashdiscover" },
    { id: 4, label: "4K" },
  ],
  mappings: [],
};

beforeEach(() => {
  check.mockReset();
  check.mockResolvedValue(OK);
  callGQL.mockReset();
  callGQL.mockImplementation((query: string) => {
    if (query.includes("findGroups")) {
      return Promise.resolve({
        findGroups: {
          groups: [{ id: "g1", name: "JAV" }],
        },
      });
    }
    if (query.includes("findTags")) {
      return Promise.resolve({
        findTags: { tags: [{ id: "11", name: "Whisparr" }] },
      });
    }
    return Promise.resolve({});
  });
  installReactDom();
  setLocale("");
});

afterEach(cleanup);

function mount(
  onPush = vi.fn(),
  settings: Record<string, unknown> = SETTINGS
): HTMLElement {
  return render(
    React.createElement(WhisparrPushChoice, {
      settings,
      onClose: () => undefined,
      onPush,
    })
  ).container;
}

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === text
  );
  if (!found) throw new Error(`missing button: ${text}`);
  return found as HTMLButtonElement;
}

function rootSelect(container: HTMLElement): HTMLSelectElement {
  const found = [...container.querySelectorAll("select")].find((select) =>
    [...select.options].some((option) =>
      option.textContent?.includes("/stash/archived")
    )
  );
  if (!found) throw new Error("missing root select");
  return found as HTMLSelectElement;
}

describe("the Whisparr push choice", () => {
  it("pushes the saved defaults", async () => {
    const onPush = vi.fn();
    const container = mount(onPush);
    await waitFor(() =>
      expect(button(container, t("native.actions.apply")).disabled).toBe(false)
    );
    fireEvent.click(button(container, t("native.actions.apply")));
    expect(onPush).toHaveBeenCalledWith({
      root: "/stash/archived",
      stashPath: "/data/Downloads/archived",
      qualityProfileId: "1",
      movieTags: ["3"],
      groupId: "g1",
      groupName: "JAV",
      tagIds: ["11", "12"],
    });
  });

  it("pushes the chosen root and profile", async () => {
    const onPush = vi.fn();
    const container = mount(onPush);
    await waitFor(() =>
      expect(button(container, t("native.actions.apply")).disabled).toBe(false)
    );
    fireEvent.change(rootSelect(container), { target: { value: "1" } });
    const profile = [...container.querySelectorAll("select")].find((select) =>
      [...select.options].some((option) => option.textContent === "4K")
    ) as HTMLSelectElement;
    fireEvent.change(profile, { target: { value: "2" } });
    fireEvent.click(button(container, t("native.actions.apply")));
    expect(onPush).toHaveBeenCalledWith(
      expect.objectContaining({
        root: "/stash/incoming",
        stashPath: "/data/Downloads/incoming",
        qualityProfileId: "2",
      })
    );
  });

  it("pushes the download-only defaults without import overrides", async () => {
    const onPush = vi.fn();
    const settings = {
      ...SETTINGS,
      whisparrDownloadOnly: true,
      whisparrRoots: JSON.stringify([
        { root: "/stash/archived", stashPath: "" },
      ]),
    };
    const container = mount(onPush, settings);
    await waitFor(() =>
      expect(button(container, t("native.actions.apply")).disabled).toBe(false)
    );
    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({ downloadOnly: true })
    );
    fireEvent.click(button(container, t("native.actions.apply")));
    expect(onPush).toHaveBeenCalledWith({
      root: "/stash/archived",
      stashPath: "",
      qualityProfileId: "1",
      movieTags: ["3"],
      groupId: "",
      groupName: "",
      tagIds: [],
    });
  });

  it("refuses to push when the check fails", async () => {
    check.mockResolvedValue({
      state: "fail",
      detail: { code: "common.keyRejected", params: { status: 401 } },
    });
    const container = mount();
    await waitFor(() =>
      expect(container.textContent).toContain("API key rejected")
    );
    expect(button(container, t("native.actions.apply")).disabled).toBe(true);
  });
});

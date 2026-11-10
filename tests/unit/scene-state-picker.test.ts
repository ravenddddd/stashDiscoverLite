// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/discover/use-plugin-settings", () => ({
  usePluginSettings: () => ({}),
}));

import { setPageActions } from "@/features/discover/context";
import { pageState } from "@/features/discover/state";
import { SceneStatePicker } from "@/features/discover/ui/scene-state-picker";
import { setSessionSceneState } from "@/config/scene-state";
import { t } from "@/lib/i18n";

type ElementLike = { props?: Record<string, unknown> } | null | undefined;

const setSceneState = vi.fn();

/** The button the picker renders, without going through React. */
function button(): ElementLike {
  const element = SceneStatePicker() as ElementLike;
  return element?.props?.children as ElementLike;
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  pageState.sceneState = null;
  setSessionSceneState(null);
  setSceneState.mockClear();
  setPageActions({
    render: vi.fn(),
    refresh: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
    setSceneState: (next: unknown) => setSceneState(next),
  } as never);
});

describe("the session picker in the page head", () => {
  it("names this tab's pick", () => {
    setSessionSceneState("ignored");
    expect(button()?.props?.["aria-label"]).toBe(
      t("dp.shell.sceneSession.ignored")
    );
  });

  it("follows the default while this tab has none", () => {
    expect(button()?.props?.["aria-label"]).toBe(
      t("dp.shell.sceneSession.normal")
    );
  });

  it("is not moved by the toolbar's page-layer choice", () => {
    // The toolbar writes the address; this button speaks for the session.
    pageState.sceneState = "wanted";
    expect(button()?.props?.["aria-label"]).toBe(
      t("dp.shell.sceneSession.normal")
    );
  });

  it("flips the session from its own answer, and drops the page layer", () => {
    pageState.sceneState = "ignored";
    const onClick = button()?.props?.onClick as () => void;
    onClick();
    // Session pick goes default (normal) → wanted, not page (ignored) → normal.
    expect(button()?.props?.["aria-label"]).toBe(
      t("dp.shell.sceneSession.wanted")
    );
    // The page layer is cleared so the session's answer is what answers.
    expect(setSceneState).toHaveBeenCalledWith(null);
  });
});

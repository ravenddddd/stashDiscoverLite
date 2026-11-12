// @vitest-environment jsdom
/**
 * The state card Stash's "edit filters" dialog is given.
 *
 * Stash cannot be made to draw our editor, so the card is an empty criterion
 * plus our rows mounted into its body; the selection only leaves this module
 * when Apply is pressed, and then through the sidebar section — which is where
 * the history lives. These pin the register, the mount and that hand-off.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import {
  installEditFilterCard,
  registerStateCriterionOption,
  setApplyHandler,
  STATE_CRITERION_TYPE,
} from "@/features/entity/edit-filter-card";
import type { ListFilterModel } from "@/features/entity/state-filter-model";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { vi } from "vitest";

const applied = {
  criteria: [] as unknown[],
  options: { criterionOptions: [] },
  clone: () => applied,
  makeQueryParameters: () => "",
} as unknown as ListFilterModel;

vi.mock("@/features/entity/native-filters", () => ({
  publishedListFilter: () => applied,
}));

function model(options: Array<Record<string, unknown>> = []): ListFilterModel {
  return {
    criteria: [],
    options: { criterionOptions: options as never },
    clone: () => model(options),
    makeQueryParameters: () => "",
  };
}

function dialog(): HTMLElement {
  const modal = document.createElement("div");
  modal.className = "edit-filter-dialog";
  modal.innerHTML = `
    <div class="criterion-list">
      <div class="card" data-type="${STATE_CRITERION_TYPE}">
        <button class="filter-item-header">
          <span class="mr-auto"><span>state</span></span>
        </button>
        <div class="card-body"></div>
      </div>
    </div>
    <div class="modal-footer"><button class="btn btn-primary">Apply</button></div>
  `;
  document.body.appendChild(modal);
  return modal;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("registerStateCriterionOption", () => {
  it("adds one option to the list's table, once", () => {
    const options: Array<Record<string, unknown>> = [];
    const filter = model(options);
    registerStateCriterionOption(filter);
    registerStateCriterionOption(filter);

    expect(options).toHaveLength(1);
    expect(options[0]?.type).toBe(STATE_CRITERION_TYPE);
  });

  it("titles the card with the reader's word, which is also its search term", () => {
    const options: Array<Record<string, unknown>> = [];
    const filter = model(options);

    registerStateCriterionOption(filter);
    // Stash formats a missing id as the id itself, so the title is this word
    // and the dialog's search box matches it as typed.
    expect(options[0]?.messageID).toBe("State");

    setLocale("zh-CN");
    registerStateCriterionOption(filter);
    expect(options[0]?.messageID).toBe("状态");
    setLocale("");
  });

  it("mints a criterion Stash's dialog can draw but never applies", () => {
    const options: Array<Record<string, unknown>> = [];
    registerStateCriterionOption(model(options));
    const opt = options[0] as { makeCriterion(): Record<string, unknown> };
    const criterion = opt.makeCriterion() as {
      isValid(): boolean;
      toQueryParams(): Record<string, unknown>;
      modifierCriterionOption(): { options: string[] };
      getId(): string;
      applyToCriterionInput(input: Record<string, unknown>): void;
    };

    // Empty on purpose: the fallback editor draws nothing, and an invalid
    // criterion is dropped rather than committed.
    expect(criterion.modifierCriterionOption().options).toEqual([]);
    expect(criterion.isValid()).toBe(false);
    expect(criterion.getId()).toBe(STATE_CRITERION_TYPE);
    // If it ever did serialise, the type Stash understands is the one it uses.
    expect(criterion.toQueryParams()).toEqual({
      type: "custom_fields",
      value: [],
    });
    const input: Record<string, unknown> = {};
    criterion.applyToCriterionInput(input);
    expect(input).toEqual({});
  });
});

describe("the card", () => {
  it("mounts the picker into the card body and words the header", async () => {
    installReactDom();
    installEditFilterCard();
    const modal = dialog();

    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-card-slot")).not.toBeNull();
    });
    const slot = modal.querySelector(".sdl-state-card-slot") as HTMLElement;
    // The empty state: (Any), (None), subscribed, ignored — in Stash's own
    // dialog row markup, which is what the card body's styles are written for.
    await waitFor(() => {
      expect(slot.querySelectorAll(".selectable-filter li").length).toBe(4);
    });
    // Closed without Apply: nothing is handed over, and the card goes away.
    const handler = vi.fn();
    setApplyHandler(handler);
    modal.remove();
    await waitFor(() => {
      expect(document.querySelector(".sdl-state-card-slot")).toBeNull();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(handler).not.toHaveBeenCalled();
    setApplyHandler(null);
  });

  it("shows a chip for the card's choice, and the chip's ✕ clears the card", async () => {
    installReactDom();
    setNativeFormatter((descriptor) =>
      descriptor.id === "criterion_modifier.equals" ? "is" : descriptor.id
    );
    installEditFilterCard();
    const modal = dialog();

    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-card-slot")).not.toBeNull();
    });
    const slot = modal.querySelector(".sdl-state-card-slot") as HTMLElement;

    const ignore = [...slot.querySelectorAll(".unselected-object")].find(
      (row) => row.textContent?.includes("Ignore")
    ) as HTMLElement;
    // The row's click lives on the anchor inside it, as Stash's rows do.
    fireEvent.click(ignore.querySelector("a") as HTMLElement);

    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-chip")?.textContent).toContain(
        "Ignore"
      );
    });
    // Ours, in Stash's row, worded by us.
    expect(
      modal.querySelector(".sdl-state-chip .sdl-state-chip-label")?.textContent
    ).toBe("State is Ignore");
    // The chosen row moved to the chosen list.
    expect(slot.querySelector(".selected-object")?.textContent).toContain(
      "Ignore"
    );

    (modal.querySelector(".sdl-state-chip button") as HTMLElement).click();
    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-chip")).toBeNull();
    });
    // And the card is back to nothing chosen.
    expect(slot.querySelector(".selected-object")).toBeNull();

    setNativeFormatter(null);
    modal.remove();
  });

  it("clears with Stash's clear-all, which knows nothing about our value", async () => {
    installReactDom();
    installEditFilterCard();
    const modal = dialog();
    // Stash draws this button only when the working copy has criteria; ours is
    // a plain node so the handler has something to click.
    const clearAll = document.createElement("button");
    clearAll.className = "clear-all-button";
    modal.querySelector(".criterion-list")?.appendChild(clearAll);

    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-card-slot")).not.toBeNull();
    });
    const slot = modal.querySelector(".sdl-state-card-slot") as HTMLElement;
    const ignore = [...slot.querySelectorAll(".unselected-object")].find(
      (row) => row.textContent?.includes("Ignore")
    ) as HTMLElement;
    fireEvent.click(ignore.querySelector("a") as HTMLElement);

    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-chip")).not.toBeNull();
    });
    fireEvent.click(clearAll);
    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-chip")).toBeNull();
    });
    expect(slot.querySelector(".selected-object")).toBeNull();
    modal.remove();
  });

  it("hands the working copy over after Apply, once", async () => {
    installReactDom();
    installEditFilterCard();
    const modal = dialog();
    const handler = vi.fn();
    setApplyHandler(handler);

    await waitFor(() => {
      expect(modal.querySelector(".sdl-state-card-slot")).not.toBeNull();
    });
    const slot = modal.querySelector(".sdl-state-card-slot") as HTMLElement;
    const ignore = [...slot.querySelectorAll(".unselected-object")].find(
      (row) => row.textContent?.includes("Ignore")
    ) as HTMLElement;
    fireEvent.click(ignore.querySelector("a") as HTMLElement);

    (
      modal.querySelector(".modal-footer button.btn-primary") as HTMLElement
    ).click();

    await waitFor(() => {
      expect(handler).toHaveBeenCalledTimes(1);
    });
    expect(handler.mock.calls[0]?.[0]).toBe(applied);
    expect(handler.mock.calls[0]?.[1]).toEqual({
      modifier: "",
      included: ["ignored"],
      excluded: [],
    });
    setApplyHandler(null);
    modal.remove();
  });
});

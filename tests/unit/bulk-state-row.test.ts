// @vitest-environment jsdom
/**
 * The state row appearing in a bulk dialog.
 *
 * The dialog cannot be patched, so its class name is the contract: when one of
 * the three dialogs is in the document, the row goes into its form; when it
 * closes, the row and its pending value go with it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import { installBulkStateRow } from "@/features/entity/state/bulk";
import { reactSelect } from "@/native/stash";
import { installFontAwesome } from "../helpers/native-stubs";

function dialog(className: string): HTMLElement {
  const modal = document.createElement("div");
  modal.className = className;
  const form = document.createElement("form");
  const first = document.createElement("div");
  first.textContent = "Stash's own row";
  form.appendChild(first);
  modal.appendChild(form);
  document.body.appendChild(modal);
  return modal;
}

beforeEach(() => {
  installFontAwesome({
    faSatelliteDish: { iconName: "satellite-dish" },
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("reactSelect", () => {
  it("accepts the forwardRef object Stash actually exports", () => {
    installReactDom();
    const forwardRefLike = { $$typeof: Symbol.for("react.forward_ref") };
    (
      window as unknown as {
        PluginApi: { libraries: Record<string, unknown> };
      }
    ).PluginApi.libraries.ReactSelect = { default: forwardRefLike };

    expect(reactSelect()).toBe(forwardRefLike);

    delete (
      window as unknown as { PluginApi: { libraries: Record<string, unknown> } }
    ).PluginApi.libraries.ReactSelect;
    expect(reactSelect()).toBeNull();
  });
});

describe("installBulkStateRow", () => {
  it("puts the row at the top of an open dialog's form, and takes it away with it", async () => {
    installReactDom();
    installBulkStateRow();

    const modal = dialog("edit-performers-dialog");
    await waitFor(() => {
      expect(modal.querySelector(".sdl-bulk-state-slot")).not.toBeNull();
    });

    const form = modal.querySelector("form") as HTMLFormElement;
    expect(form.firstElementChild?.className).toBe("sdl-bulk-state-slot");
    const select = form.querySelector("select") as HTMLSelectElement;
    // Leave unchanged, subscribed, ignored, clear.
    expect(select.options.length).toBe(4);
    expect(select.value).toBe("");
    expect(
      form.querySelector(".sdl-plugin-mark[data-icon='satellite-dish']")
    ).not.toBeNull();

    modal.remove();
    await waitFor(() => {
      expect(document.querySelector(".sdl-bulk-state-slot")).toBeNull();
    });
  });
});

// @vitest-environment jsdom
/**
 * The state riding along with Stash's bulk update.
 *
 * The dialog cannot be given a field, so the field is merged into the mutation
 * on its way out. What these pin is the merge itself: the right mutation, the
 * right input, and everything the dialog already decided left alone.
 */
import { describe, expect, it } from "vitest";
import {
  bulkOperationName,
  mergeStateIntoBulk,
} from "@/features/entity/bulk-state";
import { STATE_FIELD } from "@/features/entity/entity-state-api";

function operation(
  root: string,
  input: Record<string, unknown> = { ids: ["1", "2"] }
): { query: unknown; variables: Record<string, unknown> } {
  return {
    query: {
      definitions: [
        {
          kind: "OperationDefinition",
          selectionSet: { selections: [{ name: { value: root } }] },
        },
      ],
    },
    variables: { input },
  };
}

describe("bulkOperationName", () => {
  it("reads the root field of the first definition", () => {
    expect(bulkOperationName(operation("bulkPerformerUpdate").query)).toBe(
      "bulkPerformerUpdate"
    );
  });

  it("answers nothing for a document that is not an operation", () => {
    expect(
      bulkOperationName({ definitions: [{ kind: "FragmentDefinition" }] })
    ).toBe("");
    expect(bulkOperationName(undefined)).toBe("");
  });
});

describe("mergeStateIntoBulk", () => {
  it("sets the state on the dialog's own update", () => {
    const sent = operation("bulkPerformerUpdate");
    expect(mergeStateIntoBulk("ignored", "performer", sent)).toBe(true);
    expect(sent.variables.input).toEqual({
      ids: ["1", "2"],
      custom_fields: { partial: { [STATE_FIELD]: "ignored" } },
    });
  });

  it("removes the key when the row says clear", () => {
    const sent = operation("bulkStudioUpdate");
    expect(mergeStateIntoBulk("remove", "studio", sent)).toBe(true);
    expect(sent.variables.input).toEqual({
      ids: ["1", "2"],
      custom_fields: { remove: [STATE_FIELD] },
    });
  });

  it("leaves another bulk update alone", () => {
    const sent = operation("bulkPerformerUpdate");
    expect(mergeStateIntoBulk("ignored", "tag", sent)).toBe(false);
    expect(sent.variables.input).toEqual({ ids: ["1", "2"] });

    const scenes = operation("bulkSceneUpdate");
    expect(mergeStateIntoBulk("ignored", "performer", scenes)).toBe(false);
    expect(scenes.variables.input).toEqual({ ids: ["1", "2"] });
  });

  it("answers false when there is no input to extend", () => {
    const sent = operation("bulkTagUpdate", {});
    delete (sent.variables as { input?: unknown }).input;
    expect(mergeStateIntoBulk("subscribed", "tag", sent)).toBe(false);
  });
});

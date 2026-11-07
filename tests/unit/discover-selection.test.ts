// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  batchFollowSelected,
  bindSelInteractions,
  enterSel,
  exitSel,
  pageSelItems,
  selAllPage,
  selHas,
  selKey,
  selKind,
  selToggle,
} from "@/discover/selection";
import { pageState } from "@/discover/state";
import { FOLLOW_KEY } from "@/discover/stores";

/** A stash-box scene item, as the page keeps it. */
const scene = {
  endpoint: "https://box.example",
  scene: { id: "S1", title: "One" },
};

/** A performer item, wrapped by the overview's performer modules. */
function performerItem(stashId: string) {
  return {
    endpoint: "https://box.example",
    __kind: "performer",
    performer: { stashId, name: stashId.toUpperCase() },
  };
}

type Node = HTMLElement & { __sdrItem?: unknown };

function card(className: string, item: unknown): Node {
  const node = document.createElement("div");
  node.className = className;
  (node as Node).__sdrItem = item;
  return node as Node;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  pageState.d = {};
  pageState.sel = { on: false, keys: {}, items: [], busy: false };
  pageState.refs.content = null;
  pageState.refs.page = null;
});

describe("selKey", () => {
  it("keeps scenes and performers apart and ignores case", () => {
    expect(selKey({ endpoint: "BOX", scene: { id: "ABC" } })).toBe("s:box:abc");
    expect(
      selKey({
        endpoint: "BOX",
        __kind: "performer",
        performer: { stashId: "P1" },
      })
    ).toBe("p:box:p1");
    expect(selKind({ __kind: "performer" })).toBe("performer");
    expect(selKind(scene)).toBe("scene");
  });
});

describe("the selection set", () => {
  it("identifies a performer by endpoint and id, not by object", () => {
    pageState.sel.on = true;
    selToggle(performerItem("p1"));
    expect(pageState.sel.items).toHaveLength(1);
    // A second module showing the same performer resolves to the same key.
    expect(selHas(performerItem("p1"))).toBe(true);
    expect(selHas(performerItem("p2"))).toBe(false);

    selToggle(performerItem("p1"));
    expect(pageState.sel.items).toEqual([]);
    expect(selHas(performerItem("p1"))).toBe(false);
  });

  it("reads the page from the DOM and selects it all", () => {
    const content = document.createElement("div");
    content.appendChild(card("sdr-dp-mini", performerItem("p1")));
    content.appendChild(card("scene-card", scene));
    content.appendChild(card("sdr-dp-mini", undefined));
    pageState.refs.content = content;

    enterSel();
    expect(pageSelItems()).toHaveLength(2);

    selAllPage();
    expect(pageState.sel.items).toHaveLength(2);
    selAllPage();
    expect(pageState.sel.items).toEqual([]);
  });

  it("turns a card click into a pick while selecting", () => {
    const content = document.createElement("div");
    const node = card("sdr-dp-mini", performerItem("p1"));
    content.appendChild(node);
    document.body.appendChild(content);
    pageState.refs.content = content;
    bindSelInteractions(content);

    const opened = vi.fn();
    node.addEventListener("click", opened);

    enterSel();
    node.click();
    expect(opened).not.toHaveBeenCalled();
    expect(selHas(performerItem("p1"))).toBe(true);

    exitSel();
    node.click();
    expect(opened).toHaveBeenCalledTimes(1);
    document.body.innerHTML = "";
  });
});

describe("batch follow", () => {
  it("follows the selected performers only, then leaves selection", () => {
    pageState.sel.on = true;
    pageState.sel.items = [performerItem("p1"), scene];

    batchFollowSelected();

    const stored = JSON.parse(localStorage.getItem(FOLLOW_KEY) || "{}") as {
      performers?: Record<string, unknown>;
    };
    expect(Object.keys(stored.performers || {})).toEqual(["p1"]);
    expect(pageState.sel.on).toBe(false);
    expect(pageState.sel.items).toEqual([]);
  });

  it("does nothing when only scenes are selected", () => {
    pageState.sel.on = true;
    pageState.sel.items = [scene];

    batchFollowSelected();

    expect(localStorage.getItem(FOLLOW_KEY)).toBeNull();
    expect(pageState.sel.on).toBe(true);
  });
});

// @vitest-environment jsdom
/**
 * The `c` parameter, spelled the way Stash's own address bar spells it.
 *
 * A native list applies its filters from `?c=` criteria; if the spelling
 * drifts, the link still opens the list but shows every row — a silent failure
 * nobody notices until a count and the list disagree. The literal below is
 * copied from a Stash address bar, so this pins the contract, not our reading
 * of it.
 */
import { describe, expect, it } from "vitest";
import { encodeCriterion, stashListUrl } from "@/lib/stash-list";
import { entityStateListUrl } from "@/features/entity/native-list-link";

const STATE_FIELD = "plugin.stashDiscoverLite.state";

function criteria(url: string): string[] {
  return new URL(url).searchParams.getAll("c");
}

describe("stashListUrl", () => {
  it("writes a criterion with parentheses for braces, and the six reserved characters escaped", () => {
    expect(encodeCriterion({ type: "x", value: "a&b=c;d+e?f#g" })).toBe(
      "(%22type%22:%22x%22,%22value%22:%22a%26b%3Dc%3Bd%2Be%3Ff%23g%22)"
    );
  });

  it("opens one state's entities on one source, and the whole library without one", () => {
    const scoped = entityStateListUrl(
      "studio",
      "subscribed",
      "https://javstash.org/graphql"
    );
    expect(new URL(scoped).pathname).toBe("/studios");
    expect(criteria(scoped)).toEqual([
      `("type":"custom_fields","value":[("field":"${STATE_FIELD}","value":["subscribed"],"modifier":"EQUALS")])`,
      '("type":"stash_id_endpoint","value":("endpoint":"https://javstash.org/graphql","stashID":""),"modifier":"NOT_NULL")',
    ]);

    const everywhere = entityStateListUrl("tag", "ignored");
    expect(new URL(everywhere).pathname).toBe("/tags");
    expect(criteria(everywhere)).toHaveLength(1);
  });

  it("opens the ignored list for one source: the state field AND a link to that source", () => {
    const url = stashListUrl("performers", [
      {
        type: "custom_fields",
        value: [{ field: STATE_FIELD, value: ["ignored"], modifier: "EQUALS" }],
      },
      {
        type: "stash_id_endpoint",
        value: { endpoint: "https://stashdb.org/graphql", stashID: "" },
        modifier: "NOT_NULL",
      },
    ]);

    expect(new URL(url).pathname).toBe("/performers");
    expect(criteria(url)).toEqual([
      `("type":"custom_fields","value":[("field":"${STATE_FIELD}","value":["ignored"],"modifier":"EQUALS")])`,
      '("type":"stash_id_endpoint","value":("endpoint":"https://stashdb.org/graphql","stashID":""),"modifier":"NOT_NULL")',
    ]);
  });
});

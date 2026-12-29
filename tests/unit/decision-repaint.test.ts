import { beforeEach, describe, expect, it } from "vitest";
import {
  requestDecisionRepaint,
  useDecisionRepaint,
} from "@/stores/decision-repaint";

beforeEach(() => {
  useDecisionRepaint.setState({ revision: 0 });
});

describe("the decision repaint signal", () => {
  it("bumps the revision and notifies subscribers", () => {
    const seen: number[] = [];
    const stop = useDecisionRepaint.subscribe((state) => {
      seen.push(state.revision);
    });

    requestDecisionRepaint();
    requestDecisionRepaint();
    stop();

    expect(seen).toEqual([1, 2]);
  });
});

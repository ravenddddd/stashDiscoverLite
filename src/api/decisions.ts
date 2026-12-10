/**
 * The reader's two scene decisions, as the store keeps them.
 *
 * A decision is `wanted` or `ignored`; the caller owns the scene key
 * (the endpoint and the box scene id) and the store lower-cases it.
 */
import { storeOp } from "./plugin-op";

export type DecisionKind = "ignored" | "wanted";

interface Decision {
  kind: DecisionKind;
  /** `<endpoint>:<box scene id>`, lower-cased. */
  key: string;
  created_at: number;
}

export async function decisionsList(kind?: DecisionKind): Promise<Decision[]> {
  const result = await storeOp<{ decisions: Decision[] }>(
    "decisions.list",
    kind ? { kind } : {}
  );
  return result?.decisions ?? [];
}

export async function decisionSet(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ kind: string; key: string }> {
  return storeOp("decisions.set", { kind, endpoint, scene_id: sceneId });
}

export async function decisionClear(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ kind: string; key: string; removed: number }> {
  return storeOp("decisions.clear", { kind, endpoint, scene_id: sceneId });
}

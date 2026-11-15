import { beforeEach, describe, expect, it } from "vitest";
import {
  getBackendHealth,
  setBackendHealth,
  useBackendHealth,
} from "@/stores/backend-health";

describe("backend health", () => {
  beforeEach(() => setBackendHealth("unknown"));

  it("starts unknown: the probe has not answered yet", () => {
    expect(getBackendHealth()).toBe("unknown");
  });

  it("stores the probe's answer", () => {
    setBackendHealth("missing");
    expect(getBackendHealth()).toBe("missing");
    expect(useBackendHealth.getState().health).toBe("missing");
  });
});

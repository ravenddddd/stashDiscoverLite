// @vitest-environment node
/**
 * The documentation link's derivation.
 *
 * The build substitutes this URL (see build.mjs), so what a fork ships depends
 * entirely on how a remote is read: ssh and https forms, a trailing `.git`, a
 * port, and GitLab's `/-/blob/` path.
 */
import {
  repoFor,
  repoFromUrl,
  schemaDocUrl,
  schemaDocUrlFrom,
} from "../../tools/repo.mjs";
import { describe, expect, it } from "vitest";

describe("repoFromUrl", () => {
  it("reads the ssh and https forms to the same repository", () => {
    expect(repoFromUrl("git@github.com:owner/repo.git")).toBe(
      "https://github.com/owner/repo"
    );
    expect(repoFromUrl("https://github.com/owner/repo.git")).toBe(
      "https://github.com/owner/repo"
    );
    expect(repoFromUrl("ssh://git@github.com:22/owner/repo.git")).toBe(
      "https://github.com/owner/repo"
    );
  });

  it("gives nothing for an empty or unreadable url", () => {
    expect(repoFromUrl("")).toBeNull();
    expect(repoFromUrl(undefined)).toBeNull();
    expect(repoFromUrl("/local/path/repo")).toBeNull();
  });
});

describe("schemaDocUrl", () => {
  it("links the repository's schema doc", () => {
    expect(schemaDocUrl("/nonexistent", "https://github.com/owner/repo")).toBe(
      "https://github.com/owner/repo/blob/main/doc/schema.md"
    );
  });

  it("uses GitLab's blob path on GitLab", () => {
    expect(schemaDocUrl("/nonexistent", "git@gitlab.com:owner/repo.git")).toBe(
      "https://gitlab.com/owner/repo/-/blob/main/doc/schema.md"
    );
  });

  it("carries no link when neither a remote nor a manifest url resolves", () => {
    expect(schemaDocUrl("/nonexistent", "")).toBe("");
    expect(schemaDocUrlFrom("")).toBe("");
  });
});

describe("repoFor", () => {
  it("falls back to the manifest's url without a checkout", () => {
    expect(repoFor("/nonexistent", "https://github.com/owner/repo")).toBe(
      "https://github.com/owner/repo"
    );
    expect(repoFor("/nonexistent", "")).toBeNull();
  });
});

// @vitest-environment node
/**
 * The repository a build reports, and the file links the front end derives
 * from it.
 *
 * The build substitutes only the repository (see build.mjs); the schema and
 * setup links are composed in src/lib/repo-url.ts, so this covers both the
 * remote parsing and the GitLab/GitHub path difference.
 */
import { repoFileUrl } from "@/lib/repo-url";
import { repoFor, repoFromUrl } from "../../tools/repo.mjs";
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

describe("repoFileUrl", () => {
  it("links a GitHub file on main", () => {
    expect(repoFileUrl("https://github.com/owner/repo", "doc/schema.md")).toBe(
      "https://github.com/owner/repo/blob/main/doc/schema.md"
    );
  });

  it("uses GitLab's blob path", () => {
    expect(
      repoFileUrl("https://gitlab.com/owner/repo", "README.md#docker--linux")
    ).toBe("https://gitlab.com/owner/repo/-/blob/main/README.md#docker--linux");
  });

  it("carries no link without a repository", () => {
    expect(repoFileUrl("", "doc/schema.md")).toBe("");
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

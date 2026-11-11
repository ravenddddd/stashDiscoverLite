/**
 * The repository a build reports.
 *
 * The checkout's `origin` wins, so a fork ships its own project link and its
 * own docs; a tree without git (a zip, a copied checkout) falls back to the
 * manifest's `url`, and a build that can resolve neither reports no
 * repository at all.
 *
 * The branch is `main`: the docs describe the code in the tree that built the
 * bundle, and that tree is on its default branch when it is published.
 */
import { execFileSync } from "node:child_process";

/** host/owner/repo, from a git remote or a manifest url; null if unreadable. */
export function repoFromUrl(url) {
  const text = String(url ?? "").trim();
  if (!text) return null;
  // scp-like: git@github.com:owner/repo.git
  const scp = /^[\w.-]+@([\w.-]+):(.+)$/.exec(text);
  if (scp) return `https://${scp[1]}/${stripGit(scp[2])}`;
  const web =
    /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(text);
  if (web) return `https://${web[1]}/${stripGit(web[2])}`;
  return null;
}

function stripGit(pathPart) {
  return pathPart
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
}

function originUrl(root) {
  try {
    return execFileSync("git", ["-C", root, "remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

export function repoFor(root, manifestUrl) {
  return repoFromUrl(originUrl(root)) ?? repoFromUrl(manifestUrl);
}

export function schemaDocUrlFrom(repo) {
  if (!repo) return "";
  // GitLab keeps blobs under /-/blob/; GitHub and Gitea do not.
  const at = /(^|\/\/)([^/]*\.)?gitlab\./.test(repo) ? "/-/blob/" : "/blob/";
  return `${repo}${at}main/doc/schema.md`;
}

export function schemaDocUrl(root, manifestUrl) {
  return schemaDocUrlFrom(repoFor(root, manifestUrl));
}

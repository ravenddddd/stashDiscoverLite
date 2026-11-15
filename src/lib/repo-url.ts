/**
 * A file's URL in the repository the build reports.
 *
 * The build knows only the repository; where in it a link points belongs to
 * the front end. GitLab keeps its files under `/-/blob/`; GitHub and Gitea do
 * not. The branch is `main`: the links describe the tree that built the
 * bundle, and that tree is on its default branch when it is published.
 */
export function repoFileUrl(repo: string, path: string): string {
  if (!repo) return "";
  const at = /(^|\/\/)([^/]*\.)?gitlab\./.test(repo) ? "/-/blob/" : "/blob/";
  return `${repo}${at}main/${path.replace(/^\/+/, "")}`;
}

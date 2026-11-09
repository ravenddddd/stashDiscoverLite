import type { Page, Route } from "@playwright/test";
import { boxPerformers, boxSceneDetail, boxSceneList } from "./fixtures/box";
import { configuration } from "./fixtures/configuration";
import {
  performer,
  performerWithoutIds,
  performersIndex,
} from "./fixtures/performer";
import { emptyScenePage, localOwnedScenes } from "./fixtures/scenes";

/**
 * Answers GraphQL from fixtures instead of a real Stash or stash-box.
 *
 * One handler covers both endpoints: the local `/graphql`, which the SPA and
 * the plugin share, and the stash-box hosts. The plugin's own queries are
 * anonymous — its bundled `callGQL` sends no operation name — so dispatch is by
 * operation name first and by query content second.
 *
 * Anything unrecognised falls through to the real Stash. That keeps the host
 * application working (SystemStatus, the plugin list, other plugins' queries)
 * without this file having to know about them. It never writes: the fallthrough
 * operations are reads, and none of the fixtures are mutations.
 */

const BOX_HOSTS = ["stashdb.org", "javstash.org", "theporndb.net"];

/** A 1x1 PNG, so the stubbed local images actually decode. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

interface GraphQLBody {
  query?: string;
  variables?: Record<string, unknown>;
  operationName?: string | null;
}

export interface RouterOptions {
  /**
   * Let stash-box requests reach the real source. Useful while authoring a
   * fixture, never enabled by the committed specs.
   */
  realBox?: boolean;
}

export async function installGraphQLRouter(
  page: Page,
  options: RouterOptions = {}
): Promise<void> {
  // Covers are served from the plugin asset route after `image.ensure`; the
  // files do not exist on the test host, so answer them here.
  await page.route("**/plugin/stashDiscover-ravend/assets/cache/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL })
  );

  await page.route("**/graphql", async (route) => {
    const body = readBody(route);
    if (!body) return route.continue();

    const host = new URL(route.request().url()).hostname;
    if (isBoxHost(host)) {
      if (options.realBox) return route.continue();
      return fulfill(route, boxResponse(body));
    }

    const local = localResponse(body);
    if (local === undefined) return route.continue();
    return fulfill(route, local);
  });
}

function isBoxHost(host: string): boolean {
  return BOX_HOSTS.some((name) => host === name || host.endsWith(`.${name}`));
}

function readBody(route: Route): GraphQLBody | null {
  const raw = route.request().postData();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GraphQLBody;
  } catch {
    return null;
  }
}

function fulfill(route: Route, json: unknown) {
  return route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(json),
  });
}

/** A performer by id; "2" is the one with no stash-box links. */
function performerFor(id: string) {
  return id === "2" ? performerWithoutIds : performer;
}

/**
 * The local Stash endpoint.
 *
 * `undefined` means "not ours — let the real Stash answer".
 */
function localResponse(body: GraphQLBody): unknown {
  const operation = body.operationName ?? "";
  const query = body.query ?? "";
  const id = String(body.variables?.id ?? "1");

  if (operation === "Configuration") return { data: { configuration } };
  if (operation === "FindPerformer") {
    return { data: { findPerformer: performerFor(id) } };
  }
  if (operation === "FindScenes")
    return { data: { findScenes: emptyScenePage } };
  // A named operation we do not own: SystemStatus, Plugins, another plugin's
  // queries. Let Stash answer.
  if (operation) return undefined;

  // From here on the query belongs to this plugin, which sends it anonymously.
  if (query.includes("configuration")) return { data: { configuration } };

  // The modal resolves performers and tags with one aliased query
  // (`p0: findPerformers(...) p1: findTags(...)`), so the fixture has to answer
  // under the same aliases rather than under the field name.
  const aliased: Record<string, unknown> = {};
  const aliasPattern =
    /(\w+)\s*:\s*(findPerformers|findTags|findStudios)\s*\(/g;
  for (const aliasMatch of query.matchAll(aliasPattern)) {
    const [, alias, field] = aliasMatch;
    if (!alias || !field) continue;
    aliased[alias] =
      field === "findPerformers"
        ? performersIndex
        : field === "findTags"
          ? { count: 0, tags: [] }
          : { count: 0, studios: [] };
  }
  if (Object.keys(aliased).length) return { data: aliased };

  if (/findPerformer\s*\(/.test(query)) {
    return { data: { findPerformer: performerFor(id) } };
  }
  if (/findPerformers\s*\(/.test(query)) {
    return { data: { findPerformers: performersIndex } };
  }
  if (/findScenes\s*\(/.test(query)) {
    // Ownership keys and the SPA's scene list both land here; the plugin reads
    // only id/code/stash_ids from them.
    return { data: { findScenes: localOwnedScenes } };
  }
  if (/findTags\s*\(/.test(query)) {
    return { data: { findTags: { count: 0, tags: [] } } };
  }
  if (/findStudios\s*\(/.test(query)) {
    return { data: { findStudios: { count: 0, studios: [] } } };
  }
  // runPluginOperation falls through to the real Stash: the plugin's own
  // store is what the React card path reads, and mocking it would hide that.
  if (query.includes("runPluginOperation")) {
    const args = body.variables?.a as
      | { mode?: string; op?: string; payload?: { urls?: string[] } }
      | undefined;
    if (args?.mode === "image") {
      return { data: { runPluginOperation: imageResponse(args) } };
    }
    // The studio page's profile: answering here keeps the spec off the source.
    if (args?.mode === "store" && args?.op === "box.studio") {
      return {
        data: { runPluginOperation: { studio: studioProfile, cached: true } },
      };
    }
    // The tag page's profile, likewise.
    if (args?.mode === "store" && args?.op === "box.tag") {
      return {
        data: { runPluginOperation: { tag: tagProfile, cached: true } },
      };
    }
    return undefined;
  }
  return { data: null };
}

/** `box.tag`: one tag's page fields, whatever id was asked for. */
const tagProfile = {
  id: "tag-1",
  name: "Test Tag",
  description: "About the tag.",
  aliases: ["Test Alias"],
  category: { id: "c1", name: "Fetish" },
};

/** `box.studio`: one studio's page fields, whatever id was asked for. */
const studioProfile = {
  id: "studio-1",
  name: "Test Studio",
  image: "",
  aliases: ["Test Alias"],
  urls: ["https://studio.test/"],
  parent: { id: "studio-parent", name: "Parent Studio" },
};

/** `image.ensure` / `image.reconcile`: every URL maps to one stub file. */
function imageResponse(args: {
  op?: string;
  payload?: { urls?: string[] };
}): unknown {
  if (args.op === "image.reconcile") return { rows: 0, files: 0 };
  const urls = args.payload?.urls ?? [];
  const files: Record<string, string> = {};
  for (const url of urls) files[url] = "cache/test.png";
  return { files, errors: {}, evicted: 0 };
}

/** The stash-box endpoint. */
function boxResponse(body: GraphQLBody): unknown {
  const query = body.query ?? "";
  if (query.includes("queryScenes")) {
    return { data: { queryScenes: boxSceneList } };
  }
  if (/findScene\s*\(/.test(query))
    return { data: { findScene: boxSceneDetail } };
  if (query.includes("searchPerformer")) {
    return { data: { searchPerformer: boxPerformers } };
  }
  if (query.includes("queryPerformers")) {
    return { data: { queryPerformers: boxPerformers } };
  }
  return { data: null };
}

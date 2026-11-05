import { expect, test } from "@playwright/test";

/**
 * The point of the server-side store: a browser with no localStorage — a
 * private window, a fresh profile — still sees the decisions made elsewhere.
 *
 * A preference is written through the plugin operation, then a brand-new
 * context loads Stash and must hydrate that preference into its own
 * localStorage. The probe is removed afterwards; the store belongs to the test
 * instance, not to Stash's library, so writing it is allowed.
 */

const PLUGIN_ID = "stashDiscover-ravend";

const RUN_OP = `mutation($id:ID!,$a:Map!){runPluginOperation(plugin_id:$id,args:$a)}`;

function contextOptions() {
  const apiKey = process.env.STASH_API_KEY ?? "";
  return {
    baseURL: process.env.STASH_URL,
    ...(apiKey ? { extraHTTPHeaders: { ApiKey: apiKey } } : {}),
  };
}

async function storeOp(
  request: import("@playwright/test").APIRequestContext,
  args: Record<string, unknown>
): Promise<void> {
  const response = await request.post("/graphql", {
    data: {
      query: RUN_OP,
      variables: { id: PLUGIN_ID, a: { mode: "store", ...args } },
    },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { errors?: unknown[] };
  expect(body.errors ?? []).toEqual([]);
}

test("a private window hydrates decisions from the server", async ({
  browser,
}) => {
  const writer = await browser.newContext(contextOptions());
  const reader = await browser.newContext(contextOptions());
  const probe = `e2e-${Date.now()}`;

  try {
    await storeOp(writer.request, {
      op: "patch",
      payload: {
        ops: [
          {
            op: "pref.set",
            key: "discover",
            value: JSON.stringify({ probe }),
          },
        ],
      },
    });

    const page = await reader.newPage();
    await page.goto("/");
    await page.waitForFunction(
      () => Boolean((window as { SDR?: { store?: unknown } }).SDR?.store),
      undefined,
      { timeout: 20_000 }
    );
    await page.evaluate(() => {
      const bridge = (
        window as { SDR?: { store?: { ready(): Promise<void> } } }
      ).SDR;
      return bridge?.store?.ready();
    });

    const prefs = await page.evaluate(() =>
      localStorage.getItem("SDR:dp:prefs")
    );
    expect(JSON.parse(prefs ?? "{}")).toMatchObject({ probe });
  } finally {
    await storeOp(writer.request, {
      op: "patch",
      payload: { ops: [{ op: "pref.del", key: "discover" }] },
    });
    await writer.close();
    await reader.close();
  }
});

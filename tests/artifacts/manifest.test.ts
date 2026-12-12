import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";

/**
 * The build's contract, asserted against what actually gets packaged.
 *
 * These run after `pnpm build` (see the `test` script) and read dist/, not the
 * sources: a manifest that parses in the repository root but is copied to the
 * wrong name, or a prefix that survived the rename in one file, is the kind of
 * failure that only shows up when Stash loads the plugin — or worse, when it
 * does not.
 */

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const pkg = JSON.parse(
  fs.readFileSync(path.join(ROOT, "package.json"), "utf8")
) as { version: string };
const ID = "stashDiscoverLite";

const manifestText = fs.readFileSync(path.join(DIST, `${ID}.yml`), "utf8");
const manifest = load(manifestText) as Record<string, unknown>;

const ui = manifest.ui as {
  javascript: string[];
  css: string[];
  assets: Record<string, string>;
};

const exec = manifest.exec as string[];

/** Every text file in dist/, with the path relative to dist/. */
function distFiles(): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        out.push([
          path.relative(DIST, full).split(path.sep).join("/"),
          fs.readFileSync(full, "utf8"),
        ]);
      }
    }
  };
  walk(DIST);
  return out;
}

describe("the manifest", () => {
  it("is named after the plugin ID", () => {
    expect(fs.existsSync(path.join(DIST, `${ID}.yml`))).toBe(true);
  });

  it("names itself and declares the fork's version", () => {
    expect(manifest.name).toBe(ID);
    expect(manifest.version).toBe(pkg.version);
  });

  it("points every ui.javascript and ui.css entry at a file that exists", () => {
    for (const file of [...ui.javascript, ...ui.css]) {
      expect(fs.existsSync(path.join(DIST, file)), file).toBe(true);
    }
  });

  it("runs a Python entry point that exists", () => {
    const script = exec[exec.length - 1] ?? "";
    const name = path.basename(script);
    expect(script).toContain("stashDiscoverLite.py");
    expect(fs.existsSync(path.join(DIST, name)), name).toBe(true);
  });

  it("serves only assets/, not the whole plugin directory", () => {
    // The upstream mapping was `/: .`, which made the Python sources readable
    // anonymously at /plugin/<id>/assets/.
    expect(ui.assets).toEqual({ "/": "assets" });
    // The directory carries the card's placeholder image and no code: the
    // Discover page is part of the bundle since 3.31.390.
    expect(fs.existsSync(path.join(DIST, "assets", "discover.js"))).toBe(false);
    expect(fs.existsSync(path.join(DIST, "assets", "performer.svg"))).toBe(
      true
    );
  });

  it("ships the backend package the entry point imports", () => {
    for (const file of [
      "backend/__init__.py",
      "backend/entry/main.py",
      "backend/store/schema.py",
    ]) {
      expect(fs.existsSync(path.join(DIST, file)), file).toBe(true);
    }
    // Bytecode from a local run must never be packaged.
    expect(fs.existsSync(path.join(DIST, "backend", "__pycache__"))).toBe(
      false
    );
  });

  it("ships the licences and notice the README points at", () => {
    // The package is what a reader receives: the AGPL and MIT terms apply to
    // that copy, and the README names these files.
    for (const file of [
      "LICENSE",
      "NOTICE",
      "LICENSES/MIT.txt",
      "LICENSES/AGPL-3.0-only.txt",
    ]) {
      expect(fs.existsSync(path.join(DIST, file)), file).toBe(true);
    }
  });

  it("declares no CSP origins", () => {
    // Stash merges a plugin's `csp` into the CSP of every page it serves, so a
    // grant is not scoped to the plugin page. Nothing in the browser talks to
    // a stash-box or a scraper host — those requests run in the Python
    // process — and images already load under Stash's `img-src data: *`.
    const csp = (ui as unknown as { csp?: { "connect-src"?: string[] } }).csp;
    expect(csp?.["connect-src"] ?? []).toEqual([]);
  });
});

describe("the version", () => {
  it("is the same in the manifest and in the bundle", () => {
    // Stash reads the manifest; the bundle's banner is what a person sees in
    // the console, and the two drifting apart has already cost upstream a
    // release. One version, read from two files.
    const bundle = fs.readFileSync(
      path.join(DIST, ui.javascript[0] ?? ""),
      "utf8"
    );
    const version = String(manifest.version);
    const declared =
      /PLUGIN_VERSION\s*=\s*"([^"]+)"/.exec(bundle)?.[1] ??
      // A minified bundle inlines the constant and drops its name; the
      // literal still reaches the console lines and the page's data attribute.
      (bundle.includes(version) ? version : undefined);
    expect(declared).toBe(version);
  });
});

describe("the bundles", () => {
  it("parses as a script", () => {
    for (const file of ui.javascript) {
      const source = fs.readFileSync(path.join(DIST, file), "utf8");
      expect(() => new Function(source)).not.toThrow();
      expect(source).toContain("sdl");
    }
  });

  it("has a stylesheet that carries the new prefix", () => {
    const css = ui.css
      .map((file) => fs.readFileSync(path.join(DIST, file), "utf8"))
      .join("\n");
    expect(css.length).toBeGreaterThan(1000);
    expect(css).toContain(".sdl-");
    expect(css).not.toContain(".ssd-");
  });

  it("takes its accent colour from Stash's own variable", () => {
    // A theme repaints `--primary`; the plugin reads it directly, with no
    // intermediate token and no literal fallback.
    const css = ui.css
      .map((file) => fs.readFileSync(path.join(DIST, file), "utf8"))
      .join("\n");
    expect(css).toContain("var(--primary)");
    expect(css).not.toContain("#137cbd");
    expect(css).not.toContain("#0f9960");
    expect(css).not.toContain("--sdl-sx-acc");
    expect(css).not.toContain("--sdl-sx-gr");
  });
});

describe("the stylesheet partials", () => {
  const dir = path.join(ROOT, "src", "styles");
  const order = [
    ...fs
      .readFileSync(path.join(dir, "index.css"), "utf8")
      .matchAll(/@import\s+["']\.\/([\w-]+)\.css["']/g),
  ].map((match) => match[1]);
  const partials = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".css") && file !== "index.css")
    .map((file) => file.replace(/\.css$/, ""));

  it("lists every partial, once, in index.css", () => {
    // An orphan partial would never ship, and a name with no file would fail
    // the build; both are silent without this check.
    expect([...partials].sort()).toEqual([...order].sort());
    expect(new Set(order).size).toBe(order.length);
  });

  it("ships them concatenated in that order", () => {
    const shipped = fs.readFileSync(path.join(DIST, `${ID}.css`), "utf8");
    const expected = order
      .map((name) => fs.readFileSync(path.join(dir, `${name}.css`), "utf8"))
      .join("\n");
    expect(shipped).toBe(expected);
  });
});

describe("the rename", () => {
  const files = distFiles();

  /** Checks a pattern against every packaged text file, reporting where it was found. */
  function expectAbsent(pattern: RegExp) {
    const hits = files
      .filter(([, text]) => pattern.test(text))
      .map(([file]) => file);
    expect(hits, `${pattern} survived in: ${hits.join(", ")}`).toEqual([]);
  }

  it("leaves no reference to the old plugin ID", () => {
    // The page address and the plugin ID are both `stashDiscoverLite` now;
    // the old fork's ID must be gone from every packaged file.
    expectAbsent(/stashDiscover-ravend/i);
    expectAbsent(/\/plugins\/stashDiscover(?!Lite)/);
    expectAbsent(/\/plugin\/stashDiscover\//);
    expectAbsent(/stashDiscover\.(yml|js|css|py)/);
    expectAbsent(/"stashDiscover"/);
    // A bare bracketed tag (`[stashDiscover] this Stash ...`) slipped past the
    // patterns above once; the space keeps the README's upstream link
    // (`[stashDiscover](https://...)`) out of this check.
    expectAbsent(/\[stashDiscover\] /);
  });

  it("leaves no reference to the old sdr prefix", () => {
    // The prefix moved with the ID: classes, storage keys, events and the
    // build-time constant all say sdl now.
    expectAbsent(/\bsdr-/);
    expectAbsent(/\bSDR\b/);
    expectAbsent(/\bsdr\b/);
    expectAbsent(/__SDR_/);
  });

  it("leaves no reference to the old globals or storage keys", () => {
    expectAbsent(/\bwindow\.SSD\b/);
    expectAbsent(/\bSSD[:.]/);
    expectAbsent(/["'`]SSD["'`]/);
  });

  it("leaves no old CSS prefix", () => {
    expectAbsent(/\bssd-/);
    expectAbsent(/\bSSD-/);
  });

  it("leaves no theme variables outside the new namespace", () => {
    // `--sdl-sx-*` is the renamed form; a bare `--sx-*` would be a variable the
    // theme writer and the stylesheet no longer agree on.
    expectAbsent(/(?<!sdl-)--sx-/);
  });

  it("leaves no old event or data-attribute names", () => {
    expectAbsent(/["'`]ssd:/);
    expectAbsent(/data-ssd-/);
    expectAbsent(/__ssd/);
  });
});

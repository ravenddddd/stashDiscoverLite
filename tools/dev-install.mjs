#!/usr/bin/env node
/**
 * Install the current build on a development Stash, without publishing anything.
 *
 * The whole point is the *same* mechanism Stash uses for a release: build the
 * package, write a local `index.yml`, serve it over HTTP, and let Stash's own
 * package manager download, check the sha256, unpack and load it. Nothing is
 * copied onto the server by hand, so no NAS filesystem access is needed, and
 * the published index only ever carries stable versions.
 *
 * What it does:
 *
 *   1. runs the build command (unless --no-build);
 *   2. reads the version from the built manifest and derives a dev version
 *      `x.y.z-dev.<stamp>` (`3.0.0` → `3.0.0-dev.20261105190000`): the release
 *      part stays, `-dev` marks it as a prerelease, and the UTC stamp keeps
 *      each build distinct;
 *   3. zips dist/ flat into <siteDir>/<id>.zip, patching the manifest's version
 *      inside the zip only — the source tree keeps its stable version;
 *   4. writes <siteDir>/index.yml with the zip's sha256;
 *   5. serves <siteDir> on 0.0.0.0:<port> for the duration of the install;
 *   6. removes any copy of the plugin installed from a different source — Stash
 *      keeps one package directory per source, so a copy left behind would show
 *      up as the same plugin ID twice;
 *   7. calls installPackages (or updatePackages when it is already installed),
 *      waits for the job to finish and checks the version that landed, then
 *      waits for Stash to report the plugin as loaded.
 *
 * --uninstall removes the plugin from every source it is recorded under, not
 * only the one this script serves.
 *
 * Options:
 *   --no-build     use the existing dist/
 *   --serve-only   only serve <siteDir> (no build, no install)
 *   --keep         leave the HTTP server running afterwards
 *   --uninstall    uninstall the plugin instead
 *   --port <n>     override the port from the config
 *
 * Configuration lives in tools/dev-install.config.json. To move this to another
 * plugin, copy this file, the config and the package.json script, and change
 * the config's id / name / description / manifest / build command.
 *
 * STASH_URL and — only when the instance has a password — STASH_API_KEY come
 * from .env, the same file the Playwright config reads. The key is never
 * printed and never written anywhere.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { dump as dumpYaml, load as loadYaml } from "js-yaml";
import { zipSync } from "fflate";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONFIG_PATH = path.join(ROOT, "tools", "dev-install.config.json");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
const siteDir = path.join(ROOT, config.siteDir ?? "_site");
const distDir = path.join(ROOT, config.distDir ?? "dist");
const port = Number(option("--port", config.port ?? 8123));

/** The .env the Playwright config also reads; a token stays out of the repo. */
function loadDotEnv() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    const key = match?.[1];
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = (match?.[2] ?? "").replace(/^["']|["']$/g, "");
  }
}

/**
 * A dev version: `x.y.z-dev.<stamp>`.
 *
 * The first three components are the manifest's release version and stay put;
 * `-dev` makes the build a prerelease of that version, and the UTC timestamp
 * keeps builds distinct. Stash decides whether a package is newer by the index
 * date, not by this string, so the stamp has no ordering duty either.
 */
function devVersion(base) {
  const core = String(base ?? "").split("-")[0];
  const [major, minor, patch] = core.split(".").map((n) => Number(n) || 0);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
  return `${major}.${minor}.${patch}-dev.${stamp}`;
}

/** Every file under dir, relative and slash-separated. */
function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

/** The LAN address a NAS can reach — not 127.0.0.1, not a VPN interface. */
function lanAddress() {
  const candidates = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      candidates.push({ name, address: addr.address });
    }
  }
  // A private address is the one a NAS on the same network can reach. The
  // first non-internal interface is not a good guess: a VPN is usually listed
  // first and answers nothing on the LAN.
  const privateAddress = candidates.find((c) => isPrivateAddress(c.address));
  return (privateAddress ?? candidates[0])?.address ?? "127.0.0.1";
}

/** RFC 1918 — the ranges a home router hands out. */
function isPrivateAddress(address) {
  return (
    address.startsWith("10.") ||
    address.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(address)
  );
}

const CONTENT_TYPES = {
  ".yml": "text/yaml; charset=utf-8",
  ".yaml": "text/yaml; charset=utf-8",
  ".zip": "application/zip",
  ".json": "application/json; charset=utf-8",
};

function serve(dir, listenPort) {
  const server = http.createServer((req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      // A malformed escape is the client's problem, not a reason to take the
      // server down mid-install.
      res.writeHead(400).end();
      return;
    }
    const file = path.join(dir, urlPath === "/" ? "index.yml" : urlPath);
    if (!file.startsWith(dir)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "content-type":
          CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
        "content-length": data.length,
      });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "0.0.0.0", () => resolve(server));
  });
}

async function serveOrExplain(dir, listenPort) {
  try {
    return await serve(dir, listenPort);
  } catch (error) {
    if (error?.code === "EADDRINUSE") {
      throw new Error(
        `port ${listenPort} is already in use — stop the other dev-install server, or pass --port <n>`
      );
    }
    throw error;
  }
}

/** Stash's own base URL, normalized: no trailing slash, with a scheme. */
function normalizeStashURL(value) {
  const url = String(value ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("STASH_URL must start with http:// or https://");
  }
  return url;
}

function gql(query, variables) {
  const headers = { "content-type": "application/json" };
  if (process.env.STASH_API_KEY) {
    headers.ApiKey = process.env.STASH_API_KEY;
  }
  return fetch(`${process.env.STASH_URL}/graphql`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
  }).then(async (res) => {
    if (!res.ok) {
      throw new Error(
        `Stash returned HTTP ${res.status}` +
          (res.status === 401
            ? " — this instance has a password; set STASH_API_KEY"
            : "")
      );
    }
    const body = await res.json().catch(() => ({}));
    if (body.errors?.length) {
      throw new Error(body.errors.map((e) => e.message).join("; "));
    }
    return body.data;
  });
}

const LOADED_QUERY = "{ plugins { id version } }";
const INSTALLED_QUERY =
  "{ installedPackages(type: Plugin) { package_id version sourceURL } }";
const JOB_QUERY = `query($id: ID!) {
  findJob(input: { id: $id }) { status error description }
}`;
const INSTALL = `mutation($type: PackageType!, $packages: [PackageSpecInput!]!) {
  installPackages(type: $type, packages: $packages)
}`;
const UPDATE = `mutation($type: PackageType!, $packages: [PackageSpecInput!]) {
  updatePackages(type: $type, packages: $packages)
}`;
const UNINSTALL = `mutation($type: PackageType!, $packages: [PackageSpecInput!]!) {
  uninstallPackages(type: $type, packages: $packages)
}`;

/** The plugin as Stash reports it loaded — the signal that a reload happened. */
async function loadedVersion(id) {
  const data = await gql(LOADED_QUERY);
  return data?.plugins?.find((p) => p.id === id)?.version ?? null;
}

/** Every installed copy of this plugin, with the source each one came from. */
async function installedCopies(id) {
  const data = await gql(INSTALLED_QUERY);
  return (data?.installedPackages ?? []).filter((p) => p.package_id === id);
}

/**
 * Runs a package job and waits for it to finish.
 *
 * The mutation returns a job id and the work happens in Stash's queue. A job
 * that FAILED or CANCELLED is unambiguous, and reporting it now is better than
 * timing out on a version that will never appear. A package failure inside a
 * FINISHED job is logged rather than returned, which is why the caller still
 * checks what actually landed.
 */
async function runJob(mutation, variables, label) {
  const data = await gql(mutation, variables);
  const jobID = Object.values(data ?? {})[0];
  if (!jobID) throw new Error(`${label}: no job id returned`);

  const started = Date.now();
  for (;;) {
    const { findJob } = await gql(JOB_QUERY, { id: String(jobID) });
    if (!findJob) throw new Error(`${label}: job ${jobID} disappeared`);
    if (findJob.status === "FINISHED") return jobID;
    if (["FAILED", "CANCELLED", "STOPPING"].includes(findJob.status)) {
      throw new Error(
        `${label} ${findJob.status.toLowerCase()}${
          findJob.error ? `: ${findJob.error}` : ""
        }`
      );
    }
    if (Date.now() - started > 120000) {
      throw new Error(`${label}: job ${jobID} did not finish within 120s`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function waitForVersion(id, want, timeoutMs = 30000) {
  const started = Date.now();
  for (;;) {
    const version = await loadedVersion(id);
    if (version === want) return version;
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        `timed out waiting for ${id} ${want} (it reports ${version ?? "not installed"})`
      );
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function main() {
  loadDotEnv();
  if (!process.env.STASH_URL)
    throw new Error("STASH_URL is not set (see .env.example)");
  process.env.STASH_URL = normalizeStashURL(process.env.STASH_URL);

  fs.mkdirSync(siteDir, { recursive: true });

  if (flag("--serve-only")) {
    const server = await serveOrExplain(siteDir, port);
    const host = config.publicHost || lanAddress();
    console.log(`serving ${siteDir} on http://${host}:${port}/index.yml`);
    process.on("SIGINT", () => server.close(() => process.exit(0)));
    return;
  }

  if (flag("--uninstall")) {
    const copies = await installedCopies(config.id);
    if (copies.length === 0) {
      console.log(`${config.id} is not installed`);
    }
    // Each copy remembers the source it came from, and Stash keeps one
    // directory per source — uninstalling through the configured source would
    // miss a copy installed from anywhere else.
    for (const copy of copies) {
      await runJob(
        UNINSTALL,
        {
          type: "Plugin",
          packages: [{ id: config.id, sourceURL: copy.sourceURL }],
        },
        `uninstall ${config.id} ${copy.version}`
      );
      console.log(
        `uninstalled ${config.id} ${copy.version} (from ${copy.sourceURL})`
      );
    }
    try {
      fs.rmSync(siteDir, { recursive: true, force: true });
    } catch {
      // The directory can be held by a server that --serve-only left running.
    }
    return;
  }

  const version = await packageBuild();
  const server = await serveOrExplain(siteDir, port);
  const sourceURL = `${sourceUrl()}/index.yml`;
  console.log(`serving ${sourceURL}`);
  console.log(`${config.id} ${version} → ${process.env.STASH_URL}`);

  try {
    const copies = await installedCopies(config.id);

    // A copy installed from another source lives in that source's directory and
    // would survive an update here, leaving Stash with the same plugin ID
    // twice. Remove those first, through the source each one records.
    for (const copy of copies) {
      if (copy.sourceURL === sourceURL) continue;
      console.log(
        `removing ${config.id} ${copy.version} installed from ${copy.sourceURL}`
      );
      await runJob(
        UNINSTALL,
        {
          type: "Plugin",
          packages: [{ id: config.id, sourceURL: copy.sourceURL }],
        },
        `remove the copy from ${copy.sourceURL}`
      );
    }

    const before =
      copies.find((c) => c.sourceURL === sourceURL)?.version ?? null;

    if (before === version) {
      console.log(`already at ${version}; nothing to do`);
    } else {
      await runJob(
        before ? UPDATE : INSTALL,
        { type: "Plugin", packages: [{ id: config.id, sourceURL }] },
        before ? `update ${config.id}` : `install ${config.id}`
      );

      // A package job reports FINISHED even when the install inside it failed
      // (the task logs the error instead of returning it), so the version that
      // landed is the real verdict.
      const landed =
        (await installedCopies(config.id)).find(
          (c) => c.sourceURL === sourceURL
        )?.version ?? null;
      if (landed !== version) {
        throw new Error(
          `installed version is ${landed ?? "not installed"}, expected ${version} — see Stash's log for the package error`
        );
      }

      await waitForVersion(config.id, version);
      console.log(`installed ${config.id} ${landed}`);
    }
  } finally {
    if (flag("--keep")) {
      console.log(`server still running on :${port} — Ctrl+C to stop`);
      process.on("SIGINT", () => server.close(() => process.exit(0)));
    } else {
      server.close();
    }
  }
}

function sourceUrl() {
  return `http://${config.publicHost || lanAddress()}:${port}`;
}

/** Builds, zips and writes the index; returns the dev version. */
async function packageBuild() {
  if (!flag("--no-build")) {
    // One shell line rather than a command plus an args array: on Windows the
    // build command is `pnpm`, which is a .cmd shim, so a shell is required —
    // and Node warns (DEP0190) when an args array is passed through one. The
    // command comes from this repository's own config, not from user input.
    const line = String(config.buildCommand ?? "pnpm build");
    const result = spawnSync(line, {
      cwd: ROOT,
      stdio: "inherit",
      shell: true,
    });
    if (result.status !== 0) throw new Error(`build failed (${result.status})`);
  }

  const manifestPath = path.join(distDir, config.manifest);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`${manifestPath} is missing — did the build run?`);
  }

  const manifest = loadYaml(fs.readFileSync(manifestPath, "utf8"));
  const version = devVersion(manifest?.version);

  const entries = walk(distDir).map((name) => {
    let data = fs.readFileSync(path.join(distDir, name));
    // Patch the version inside the package only: the source manifest stays on
    // the stable version it will be published as.
    if (name === config.manifest) {
      const patched = data
        .toString("utf8")
        .replace(/^version:\s*.*$/m, `version: ${version}`);
      data = Buffer.from(patched, "utf8");
    }
    return { name, data };
  });

  // Store-only: the package manager reads the zip once over the LAN, so
  // compressing it buys nothing. The archive format itself is fflate's, not
  // ours — a hand-written ZIP is a format to maintain for no gain.
  const zip = Buffer.from(
    zipSync(Object.fromEntries(entries.map(({ name, data }) => [name, data])), {
      level: 0,
    })
  );
  const zipName = `${config.id}.zip`;
  fs.writeFileSync(path.join(siteDir, zipName), zip);

  const index = [
    {
      id: config.id,
      name: config.name ?? config.id,
      metadata: { description: config.description ?? "" },
      version,
      date: new Date().toISOString().replace("T", " ").slice(0, 19),
      path: zipName,
      sha256: createHash("sha256").update(zip).digest("hex"),
    },
  ];
  fs.writeFileSync(
    path.join(siteDir, "index.yml"),
    dumpYaml(index, { lineWidth: -1 })
  );

  return version;
}

main().catch((error) => {
  console.error(`dev-install: ${error.message}`);
  process.exit(1);
});

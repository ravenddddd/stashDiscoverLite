#!/usr/bin/env node
/**
 * Sorts the message catalogs by key.
 *
 * Both layers are sorted: the hand-written catalogs and the generated
 * `native/` files. The catalogs hold one key per line, so the order is only a
 * convenience for reading and reviewing a diff; sorting it removes a whole
 * class of noisy changes. The full-line comment above a key belongs to that
 * key and moves with it, and the file's header comment stays at the top.
 *
 * Without arguments it rewrites the catalogs; `--check` reports the files
 * whose keys are out of order and exits non-zero, which is what `format:check`
 * runs in the test chain.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const catalogs = (dir) =>
  readdirSync(dir)
    .filter((file) => file.endsWith(".jsonc"))
    .sort()
    .map((file) => `${dir}/${file}`);

// The hand-written catalogs, then the generated native layer.
const FILES = [
  ...catalogs("src/messages"),
  ...(existsSync("src/messages/native") ? catalogs("src/messages/native") : []),
];

const CHECK = process.argv.includes("--check");
const KEY = /^(\s*)"((?:[^"\\]|\\.)+)":\s*(.*?),?\s*$/;

function parse(file, text) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  let at = 0;
  const header = [];
  while (at < lines.length && !lines[at].trim().startsWith("{")) {
    header.push(lines[at++]);
  }
  if (at === lines.length) throw new Error(`${file}: no opening brace`);
  at += 1;
  const entries = [];
  let comment = [];
  for (; at < lines.length; at += 1) {
    const line = lines[at];
    if (line.trim() === "}") break;
    if (line.trim() === "" || line.trim().startsWith("//")) {
      comment.push(line);
      continue;
    }
    const match = line.match(KEY);
    if (!match) throw new Error(`${file}:${at + 1}: unrecognised line`);
    entries.push({
      key: match[2],
      comment,
      body: `${match[1]}"${match[2]}": ${match[3]}`,
    });
    comment = [];
  }
  if (comment.length) throw new Error(`${file}: comment after the last key`);
  return { eol, header, entries, trailing: text.endsWith("\n") };
}

function isSorted(entries) {
  for (let i = 1; i < entries.length; i += 1) {
    if (entries[i - 1].key > entries[i].key) return false;
  }
  return true;
}

function sortedText({ eol, header, entries, trailing }) {
  const sorted = [...entries].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0
  );
  const out = [...header, "{"];
  sorted.forEach((entry, index) => {
    out.push(...entry.comment);
    out.push(entry.body + (index < sorted.length - 1 ? "," : ""));
  });
  out.push("}");
  return out.join(eol) + (trailing ? eol : "");
}

let failed = false;
for (const file of FILES) {
  const text = readFileSync(file, "utf8");
  const parsed = parse(file, text);
  if (isSorted(parsed.entries)) continue;
  if (CHECK) {
    const index = parsed.entries.findIndex(
      (entry, i) => i > 0 && parsed.entries[i - 1].key > entry.key
    );
    console.error(
      `${file}: ${parsed.entries[index - 1].key} sorts after ${parsed.entries[index].key}`
    );
    failed = true;
    continue;
  }
  writeFileSync(file, sortedText(parsed));
  console.log(`${file}: sorted`);
}

if (failed) process.exitCode = 1;

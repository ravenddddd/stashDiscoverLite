#!/usr/bin/env node
/**
 * Lists and slices a TypeScript module's top-level declarations.
 *
 * Splitting a 1,100-line .tsx by hand goes wrong exactly where this file goes
 * right: a type declaration has no body to brace-count, a JSDoc block belongs
 * to the declaration under it, and a `}` inside a string or a template literal
 * is not the end of anything. The scanner walks the text once, skipping
 * comments, strings and templates, so a declaration's range is its own.
 *
 * Two uses:
 *
 *   node tools/split-module.mjs list <file>
 *   node tools/split-module.mjs extract <file> <name>[,<name>...]
 *
 * `extract` prints the file's header (everything above the first declaration)
 * followed by the named declarations, which is the text a new module starts
 * from. Import pruning is the caller's job (`biome lint --write` does it).
 */
import fs from "node:fs";

const OPENERS = new Set(["{", "(", "["]);
const CLOSERS = new Set(["}", ")", "]"]);

/**
 * The offsets where comments, strings and template literals live.
 *
 * One pass, because the scanner needs to know which characters are real for
 * both goals at once: a brace inside a string is not a brace, and a comment's
 * range is what a declaration's doc block is made of.
 */
function masked(source) {
  const maskedChars = new Array(source.length).fill(false);
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? source.length : end;
      for (let j = i; j < stop; j += 1) maskedChars[j] = true;
      i = stop;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      for (let j = i; j < stop; j += 1) maskedChars[j] = true;
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < source.length) {
        if (source[j] === "\\") {
          j += 2;
          continue;
        }
        if (source[j] === ch) break;
        j += 1;
      }
      for (let k = i + 1; k < j; k += 1) maskedChars[k] = true;
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return maskedChars;
}

const DECLARATION =
  /^(export\s+)?(default\s+)?(async\s+)?(function|class|interface|type|const|let|enum)\s+([A-Za-z_$][\w$]*)/;

/** Every top-level declaration: its name, kind, and [start, end) offsets. */
export function listDeclarations(source) {
  const maskedChars = masked(source);
  const declarations = [];
  let depth = 0;
  let statementStart = -1;
  let i = 0;

  const statementAt = (offset) => {
    // The start of the line the declaration sits on, so the doc comment above
    // can be attached by the caller.
    const lineStart = source.lastIndexOf("\n", offset) + 1;
    return lineStart;
  };

  while (i < source.length) {
    const ch = source[i];
    if (!maskedChars[i] && OPENERS.has(ch)) depth += 1;
    if (!maskedChars[i] && CLOSERS.has(ch)) depth -= 1;
    if (
      depth === 0 &&
      statementStart === -1 &&
      ch !== "\n" &&
      ch !== " " &&
      ch !== "\r"
    ) {
      statementStart = i;
    }
    if (depth === 0 && statementStart !== -1) {
      const endsStatement =
        (!maskedChars[i] && (ch === ";" || ch === "}")) ||
        (ch === "\n" &&
          (source[i - 1] === undefined || source[i - 1] !== "\\"));
      if (endsStatement) {
        // A declaration that closes on a brace usually ends there, but a
        // `const f = () => { … };` ends at the semicolon beside it.
        let end = i + 1;
        if (source[i] === "}" && source[end] === ";") end += 1;
        const text = source.slice(statementAt(statementStart), end);
        const match = DECLARATION.exec(text.trimStart());
        if (match) {
          declarations.push({
            name: match[5],
            kind: match[4],
            start: statementAt(statementStart),
            end,
          });
        }
        statementStart = -1;
      }
    }
    i += 1;
  }
  return declarations;
}

/** The header (comments and imports above the first declaration). */
export function headerOf(source, declarations) {
  const first = declarations[0];
  return first ? source.slice(0, first.start) : source;
}

/** The header plus the named declarations, in the file's order. */
export function extract(source, names) {
  const declarations = listDeclarations(source);
  const wanted = new Set(names);
  const parts = declarations
    .filter((declaration) => wanted.has(declaration.name))
    .map((declaration) => source.slice(declaration.start, declaration.end));
  return headerOf(source, declarations) + parts.join("\n\n") + "\n";
}

function main(argv) {
  const [command, file, names] = argv;
  if (!file) {
    console.error("usage: split-module.mjs <list|extract> <file> [names]");
    process.exit(1);
  }
  const source = fs.readFileSync(file, "utf8");
  if (command === "list") {
    console.log(JSON.stringify(listDeclarations(source), null, 2));
    return;
  }
  if (command === "extract") {
    if (!names) {
      console.error("extract needs a comma-separated name list");
      process.exit(1);
    }
    process.stdout.write(extract(source, names.split(",")));
    return;
  }
  console.error(`unknown command: ${command}`);
  process.exit(1);
}

if (String(process.argv[1] ?? "").endsWith("split-module.mjs")) {
  main(process.argv.slice(2));
}

// Measures the bundle size of every export of the built package
// (ARCHITECTURE §7, A28): `bun build --minify` of an entry that re-exports
// one name from `dist/index.js`, and that bundle gzipped at level 6.
//
// With `--compare <version>`, also measures that version from npm and prints
// the change for each export, so release notes can give the sizes of new
// exports and say whether a bundle of `parse` alone changes. A version
// published before the rename is given with its package name, such as
// `--compare @hexlabelposition/som@0.7.0`.

import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../../", import.meta.url));
const packageName = "svg-model";

/**
 * The minified and gzipped size of a bundle, in bytes.
 */
interface Size {
  minified: number;
  gzipped: number;
}

/**
 * Formats a size in bytes as kB of 1000 bytes with one decimal, rounded half
 * up (ARCHITECTURE §7).
 *
 * @example
 * ```ts
 * kB(550); // "0.6"
 * kB(14_390); // "14.4"
 * ```
 */
function kB(bytes: number): string {
  return (Math.round(bytes / 100) / 10).toFixed(1);
}

/**
 * Formats a change in bytes with its sign, or `=` for none.
 *
 * @example
 * ```ts
 * change(0); // "="
 * change(-12); // "-12 B"
 * change(340); // "+340 B"
 * ```
 */
function change(bytes: number): string {
  if (bytes === 0) return "=";
  return `${bytes > 0 ? "+" : ""}${String(bytes)} B`;
}

/**
 * Measures the bundle of each runtime export of a built entry file.
 *
 * @param entry - The absolute path of the package's `dist/index.js`.
 * @param work - A directory for the generated entries and bundles.
 * @returns The size of each export, by name, in alphabetical order.
 */
async function measure(
  entry: string,
  work: string,
): Promise<Map<string, Size>> {
  const module = (await import(pathToFileURL(entry).href)) as object;
  const names = Object.keys(module).sort();
  const sizes = new Map<string, Size>();
  for (const name of names) {
    const input = join(work, `${name}.js`);
    const output = join(work, `${name}.min.js`);
    await writeFile(
      input,
      `export { ${name} } from ${JSON.stringify(entry)};\n`,
    );
    execFileSync("bun", ["build", input, "--minify", "--outfile", output], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    const code = await readFile(output);
    sizes.set(name, {
      minified: code.length,
      gzipped: gzipSync(code, { level: 6 }).length,
    });
  }
  return sizes;
}

/**
 * Downloads a published version of the package with `npm pack` and unpacks
 * it into a directory of its own.
 *
 * @param version - The version to download, such as `0.8.0`, or a package
 *   name with a version, such as `@hexlabelposition/som@0.7.0`.
 * @param work - An empty directory to unpack the package into.
 * @returns The absolute path of that version's `dist/index.js`.
 */
function download(version: string, work: string): string {
  const tarball = execFileSync(
    "npm",
    [
      "pack",
      version.includes("@") ? version : `${packageName}@${version}`,
      "--silent",
      "--ignore-scripts",
    ],
    { cwd: work, encoding: "utf8" },
  ).trim();
  execFileSync("tar", ["-xzf", tarball], { cwd: work });
  return join(work, "package/dist/index.js");
}

/**
 * Prints rows as a table with aligned columns, numbers right-aligned.
 */
function printTable(rows: string[][]): void {
  const widths = rows[0]?.map((_, column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  );
  for (const row of rows) {
    const cells = row.map((cell, column) => {
      const width = widths?.[column] ?? 0;
      return column === 0 ? cell.padEnd(width) : cell.padStart(width);
    });
    console.log(cells.join("  ").trimEnd());
  }
}

const compareIndex = process.argv.indexOf("--compare");
const compareVersion =
  compareIndex === -1 ? undefined : process.argv[compareIndex + 1];
if (compareIndex !== -1 && compareVersion === undefined) {
  console.error("Usage: bun run size [--compare <version>]");
  process.exit(1);
}

const work = await mkdtemp(join(tmpdir(), "svg-model-size-"));
try {
  const current = await measure(
    join(root, "dist/index.js"),
    await mkdtemp(join(work, "current-")),
  );

  if (compareVersion === undefined) {
    printTable([
      ["export", "min kB", "gzip kB"],
      ...[...current].map(([name, size]) => [
        name,
        kB(size.minified),
        kB(size.gzipped),
      ]),
    ]);
  } else {
    const published = await mkdtemp(join(work, "published-"));
    const previous = await measure(
      download(compareVersion, published),
      await mkdtemp(join(work, "previous-")),
    );
    printTable([
      ["export", "min kB", "gzip kB", `gzip vs ${compareVersion}`],
      ...[...current].map(([name, size]) => {
        const before = previous.get(name);
        return [
          name,
          kB(size.minified),
          kB(size.gzipped),
          before === undefined ? "new" : change(size.gzipped - before.gzipped),
        ];
      }),
    ]);
    const removed = [...previous.keys()].filter((name) => !current.has(name));
    if (removed.length > 0) {
      console.log(`\nRemoved since ${compareVersion}: ${removed.join(", ")}`);
    }
    const parse = current.get("parse");
    const parseBefore = previous.get("parse");
    if (parse !== undefined && parseBefore !== undefined) {
      const delta = parse.minified - parseBefore.minified;
      console.log(
        delta === 0
          ? `\nA bundle of parse alone does not change since ${compareVersion}.`
          : `\nA bundle of parse alone changes by ${change(delta)} minified since ${compareVersion}.`,
      );
    }
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

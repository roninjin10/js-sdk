import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, posix } from "node:path";

export function changes(base, committedOnly = false) {
  const git = args => execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 << 20 }).split("\0").filter(Boolean);
  const revision = git(["rev-parse", "--verify", "--end-of-options", base + "^{commit}"])[0].trim();
  if (committedOnly) return git(["diff", "--name-only", "--no-renames", "-z", revision, "HEAD", "--"]);
  return [...new Set([
    ...git(["diff", "--name-only", "--no-renames", "-z", revision, "--"]),
    ...git(["ls-files", "-z", "--others", "--exclude-standard"]),
  ])];
}

// The compiler's preprocessor retains type imports, re-exports, require and
// literal import(). For computed paths and file reads we select the reader
// conservatively. A dependency/config edit or deletion selects the full suite.
export async function impacted(tests, changed, root = "packages/web-sdk") {
  if (!changed.length) return [];
  if (changed.some(path => !path.startsWith(root + "/") || !existsSync(path) ||
      !/\/(src|tests)\/.*\.[cm]?[jt]sx?$/.test(path) || path.endsWith(".d.ts"))) return tests;
  if (changed.every(path => tests.includes(path))) return tests.filter(path => changed.includes(path));

  const { default: ts } = await import("typescript");
  const reverse = new Map();
  const seen = new Set();
  const dirty = new Set(changed);
  function scan(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    if (/\b(?:readFileSync|readFile|Bun\.file|import\.meta\.glob)\b|\b(?:import|require)\s*\((?!\s*["'])/.test(source)) dirty.add(file);
    const info = ts.preProcessFile(source, true, true);
    for (const { fileName } of [...info.importedFiles, ...info.referencedFiles]) {
      if (fileName.startsWith("@tinycloud/web-sdk") || fileName.includes("/dist/")) dirty.add(file);
      if (!fileName.startsWith(".")) continue;
      const path = posix.join(dirname(file), fileName);
      if (!path.startsWith(root + "/src/") && !path.startsWith(root + "/tests/")) {
        dirty.add(file);
        continue;
      }
      const stem = path.replace(/\.[cm]?jsx?$/, "");
      const dep = [stem + ".ts", stem + ".tsx", stem + ".mts", stem + ".cts", path,
        stem + ".js", stem + ".jsx", stem + "/index.ts", stem + "/index.tsx", stem + "/index.js"]
        .find(p => /\.[cm]?[jt]sx?$/.test(p) && existsSync(p));
      if (!dep) { dirty.add(file); continue; }
      if (!reverse.has(dep)) reverse.set(dep, new Set());
      reverse.get(dep).add(file);
      scan(dep);
    }
  }
  tests.forEach(scan);
  for (const path of dirty) for (const parent of reverse.get(path) ?? []) dirty.add(parent);
  return tests.filter(path => dirty.has(path));
}

// Deterministic largest-first partitioning lets separate machines share the
// same plan. Each worker pulls the next file when its child process exits.
export function shard(files, partition, weight) {
  if (!/^\d+\/\d+$/.test(partition)) throw Error("Expected --shard=index/count");
  const [index, count] = partition.split("/").map(Number);
  if (index < 1 || index > count || count > 1024) throw Error("Invalid shard " + partition);
  const buckets = Array.from({ length: count }, () => ({ files: [], load: 0 }));
  const weighted = files.map(file => ({ file, size: weight(file) }));
  for (const { file, size } of weighted.sort((a, b) => b.size - a.size || (a.file < b.file ? -1 : 1))) {
    const bucket = buckets.reduce((a, b) => a.load <= b.load ? a : b);
    bucket.files.push(file);
    bucket.load += Math.max(size, 1);
  }
  return buckets[index - 1].files;
}

// Surface parser errors before starting Rust, webpack, or the install step in
// CI. The full compilers still run. No type or bundle check is waived here.
export function syntaxCheck(paths) {
  const parsers = new Map();
  for (const file of paths) {
    if (!/^(packages|apps|tests)\/.*\.[jt]sx?$/.test(file) ||
        /\/dist\/|\/node_modules\/|\.d\.ts$/.test(file) || !existsSync(file)) continue;
    const loader = file.split(".").pop();
    if (!parsers.has(loader)) parsers.set(loader, new Bun.Transpiler({ loader }));
    try {
      parsers.get(loader).transformSync(readFileSync(file, "utf8"));
    } catch (error) {
      console.error("Syntax check failed in " + file);
      throw error;
    }
  }
}

// Check tracked edits as soon as Git reports them, even while it is still
// looking for new files. Both queries must succeed before a build starts.
export async function checkEdits() {
  await Promise.all([["diff", "--name-only", "--no-renames", "-z", "HEAD"],
    ["ls-files", "-z", "--others", "--exclude-standard"]].map(async args => {
    const git = Bun.spawn(["git", ...args, "--", "packages", "apps", "tests"], { stdout: "pipe", stderr: "inherit" });
    const files = await new Response(git.stdout).text();
    if (await git.exited) throw Error("Could not enumerate changed files");
    syntaxCheck(files.split("\0"));
  }));
}

if (import.meta.main) {
  syntaxCheck(changes(process.argv[2] ?? "HEAD"));
}

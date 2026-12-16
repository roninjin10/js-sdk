import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, writeFileSync } from "node:fs";

const [oldRoot, newRoot, cases] = process.argv.slice(2).map(path => resolve(path));
const history = await Bun.file(newRoot + "/scripts/smithers/benchmark/history.json").json();
const sample = await Bun.file(import.meta.dir + "/sample.json").json();
const adapter = root => import(pathToFileURL(root + "/scripts/smithers/impact.mjs").href);
const { impacted: before } = await adapter(oldRoot);
const { explain: after } = await adapter(newRoot);
process.chdir(cases);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
if (git("status", "--porcelain", "--", ".", ":(exclude).smithers-cache").length) throw Error("Use a clean disposable checkout for replay");
const rows = ["sample,id,commit,tests,before,after,failures,missed"];
for (const entry of [...sample, ...history.runs]) {
  const { pr, head, parent, merge, inventory, id } = entry;
  git("checkout", "--quiet", "--detach", head ?? merge);
  const changed = pr ? git("diff", "--name-only", "--no-renames", "-z", parent, head).split("\0").filter(Boolean)
    : entry.changed.map(i => history.paths[i]);
  const tests = pr ? ["*.test.ts", "*.test.js", "*.bun.ts", "ui/*.test.ts"].flatMap(pattern =>
    [...new Bun.Glob("packages/web-sdk/tests/" + pattern).scanSync(".")])
    : history.inventories[inventory].map(([i]) => history.paths[i]);
  if (!tests.length || tests.some(test => !existsSync(test))) throw Error("Incomplete tree " + (pr ?? id));
  const red = Object.keys(entry.failures ?? {}).map(i => tests[i]);
  const old = await before(tests, changed);
  const {selected, full} = await after(tests, changed);
  if (full?.startsWith("impact analysis failed")) throw Error(full);
  if (new Set(selected).size !== selected.length || selected.some(test => !tests.includes(test))) throw Error("Invalid selection");
  for (const file of changed) if (tests.includes(file) && !selected.includes(file)) throw Error("Changed test missing " + file);
  const missed = red.filter(test => !selected.includes(test));
  rows.push([pr ? "pr" : "run", pr ?? id, head ?? merge, tests.length, old.length, selected.length, red.length, missed.length].join(","));
  if (missed.length) console.error(id, missed);
  console.log(rows.at(-1));
}
writeFileSync(import.meta.dir + "/selection.csv", rows.join("\n") + "\n");

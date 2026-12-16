import { dirname } from "node:path";
import { readFileSync } from "node:fs";

const json = path => JSON.parse(readFileSync(path, "utf8"));

export function workspaces() {
  const packages = new Map();
  for (const pattern of json("package.json").workspaces) {
    for (const path of new Bun.Glob(pattern + "/package.json").scanSync(".")) {
      const { name, scripts = {}, dependencies, devDependencies, optionalDependencies } = json(path);
      if (!name || packages.has(name)) throw Error("Missing or duplicate workspace name in " + path);
      const deps = Object.keys({ ...dependencies, ...devDependencies, ...optionalDependencies });
      // Channel declarations refer to the Node SDK without a runtime dependency.
      if (name === "@tinycloud/courier-channels") deps.push("@tinycloud/node-sdk");
      packages.set(name, { name, dir: dirname(path), scripts, deps: [...new Set(deps)] });
    }
  }
  for (const pkg of packages.values()) pkg.deps = pkg.deps.filter(name => packages.has(name));
  return packages;
}

export function plan(packages, command, filters = []) {
  const selected = new Set();
  const expanded = new Set();
  const excluded = new Set();
  const targets = new Map();
  function select(pkg, transitive) {
    if (expanded.has(pkg.name)) return;
    selected.add(pkg.name);
    if (!transitive) return;
    expanded.add(pkg.name);
    for (const dep of pkg.deps) select(packages.get(dep), true);
  }
  for (const filter of filters) {
    const name = filter.replace(/^!/, "").replace(/\.\.\.$/, "");
    const pkg = packages.get(name) ?? [...packages.values()].find(p => "./" + p.dir === name);
    if (!pkg) throw Error("Unknown workspace filter " + filter);
    if (filter.startsWith("!")) excluded.add(pkg.name);
    else select(pkg, filter.endsWith("..."));
  }
  if (!selected.size) for (const name of packages.keys()) selected.add(name);

  function add(name, task) {
    if (excluded.has(name)) return [];
    const pkg = packages.get(name);
    const label = name + "#" + task;
    if (targets.has(label)) return [label];
    if (task !== "build" && !pkg.scripts[task]) return [];
    const target = { label, pkg, task, attrs: {}, dependencies: [] };
    targets.set(label, target);
    if (task === "doc:documenter") target.dependencies = add(name, "doc:extractor");
    else if (["test", "doc", "doc:extractor"].includes(task)) target.dependencies = add(name, "build");
    else target.dependencies = pkg.deps.flatMap(dep => add(dep, "build"));
    return [label];
  }
  for (const name of selected) {
    for (const task of command === "check" ? ["build", "lint"] : [command]) add(name, task);
  }
  if (["check", "lint"].includes(command) && selected.has("@tinycloud/replica")) add("@tinycloud/replica", "build");
  return targets;
}

export function outputDirs(dir) {
  const outputs = {
    "packages/sdk-rs": ["web-sdk-wasm", "node-sdk-wasm"],
    "packages/sdk-rs/packages/node": ["src/wasm", "dist"],
    "apps/openkey-example": ["build"],
  };
  return (outputs[dir] ?? ["dist"]).map(name => dir + "/" + name);
}

// sdk-services ships independent tsup entries. Only these build rules opt
// into the smaller surface. In particular the CLI imports the feed at run
// time, so it must still see the complete producer key, even on a JS hit.
const webConsumers = new Set([
  "packages/sdk-core", "packages/node-sdk", "packages/replica", "packages/web-sdk", "apps/openkey-example",
]);

// The two computed loaders read built-in SQLite modules and SDK version
// metadata. Any edit to either file requires a new review before reuse.
const reviewedImports = new Map([
  ["packages/replica/src/sqlite/driver.ts", "5556c99b7fa7eec343808c332691b48660256e36f012eabe73c8f3c000a5e882"],
  ["apps/openkey-example/config-overrides.js", "f4e70fef4ee36afa0814a9e8188c8281c1ae8d7444511e85d7704bad37a858b7"],
]);

export function usesWebSurface(dir, sourceFiles) {
  if (!webConsumers.has(dir)) return false;
  // A new literal reference, alias or direct source path opts the consumer
  // back into all entries. Keep this contract in sync with bundler plugins.
  for (const file of Object.keys(sourceFiles)) {
    if (!/\.[cm]?[jt]sx?$|\.json$/.test(file)) continue;
    // Exclude test code and the separate Web size audit from this import
    // check. They remain inputs of their own tasks.
    if (file.endsWith(".test.ts") || file.startsWith("packages/web-sdk/scripts/") &&
        !file.endsWith("/build-coordinationos-vendor.ts")) continue;
    const text = readFileSync(file, "utf8");
    if (/sdk-services[/\\](?:(?:dist|src)[/\\])?(?:feed\b|secrets[/\\]migrate\b|\$|["'\x60])/.test(text)) return false;
    if (/import\.meta\.glob|\brequire\.context|sdk-services["']\s*\+/.test(text)) return false;
    if (/\b(?:import|require)\s*\((?!\s*["')])/.test(text.replace(/^\s*\/\/.*$/gm, "")) &&
        sourceFiles[file] !== reviewedImports.get(file)) return false;
  }
  return true;
}

export function webSurface(visible, output) {
  const root = "packages/sdk-services/";
  if (output.length !== 1 || output[0].outDir !== root + "dist" ||
      output[0].entries.some(entry => entry.kind !== "file")) return;
  // Keep shared declarations, split chunks, manifests, config and all
  // other source (including the path read directly by Replica's plugin).
  // The services build itself still runs against its entire source tree.
  const inputs = Object.fromEntries(Object.entries(visible).filter(([path]) =>
    !path.startsWith(root + "src/feed/") && path !== root + "src/secrets/migrate.ts"));
  const entries = output[0].entries.filter(({ path }) =>
    !/^(?:feed\/index|secrets\/migrate)\.[cm]?js(?:\.map)?$/.test(path));
  return { inputs, entries };
}

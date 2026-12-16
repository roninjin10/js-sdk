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

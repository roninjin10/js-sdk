import { availableParallelism } from "node:os";

// One plan for a warm worker. Like the separate GitHub jobs, verification
// always executes, even if every build output can be restored.
export function ciPlan(graph, base) {
  const checks = new Map();
  function add(label, dependencies, ...commands) {
    for (const dep of dependencies) if (!graph.has(dep)) throw Error("Missing prerequisite " + dep);
    checks.set(label, commands);
    graph.set(label, { label, dependencies, attrs: {} });
  }
  const web = "@tinycloud/web-sdk#build";
  const vendor = web + ":coordinationos-vendor";
  const reference = ["bun", "run", "--cwd", "apps/manage-key-reference-clients"];
  // The Node wrapper materializes src/wasm. Wait for a stable source tree.
  add("ci#node-floor", ["@tinycloud/node-sdk-wasm#build"],
    ["node", "--test", ".github/scripts/check-node-floor.test.mjs"],
    ["bun", "run", "check:node-floor"]);
  add("ci#cli", ["@tinycloud/cli#build"], ["bun", "run", "smoke:cli-node20"]);
  add("ci#reference", [vendor, "@tinycloud/node-sdk#build", "@tinycloud/sdk-core#build"],
    [...reference, "typecheck"], [...reference, "test"]);
  add("ci#exports", [vendor], ["node", "--test", ".github/scripts/check-package-exports-exist.test.mjs"],
    ["node", ".github/scripts/check-package-exports-exist.mjs", "packages/web-sdk"]);
  // Keep isolation per test. Neither the affected selector nor a previous
  // test verdict can remove a file from this queue.
  add("ci#web", [vendor, "ci#exports"], ["bun", "scripts/smithers/web-tests.mjs",
    "--prebuilt", "--base=" + base, "--jobs=" + Math.min(12, availableParallelism())]);
  return checks;
}

export async function verify(label, commands) {
  const codes = await Promise.all(commands.map(async argv => {
    const child = Bun.spawn(argv, { stdout: "inherit", stderr: "inherit", stdin: "ignore" });
    return child.exited;
  }));
  const failed = codes.findIndex(code => code !== 0);
  if (failed !== -1) throw Error(label + " failed: " + commands[failed].join(" "));
}

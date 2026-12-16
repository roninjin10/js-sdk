import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { outputDirs, plan, workspaces } from "./graph.mjs";
import { lintReplica, lintRoot } from "./lint.mjs";
import { impacted, shard } from "./impact.mjs";

function temporary(run) {
  const dir = mkdtempSync(join(tmpdir(), "sdk-workspace-"));
  try { run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("all workspaces, WASM wrappers and the channel type dependency are in the graph", () => {
  const packages = workspaces();
  const graph = plan(packages, "check");
  for (const pkg of packages.values()) {
    expect(graph.has(pkg.name + "#build")).toBe(true);
    if (pkg.scripts.lint) expect(graph.has(pkg.name + "#lint")).toBe(true);
  }
  expect(graph.get("@tinycloud/courier-channels#build").dependencies).toContain("@tinycloud/node-sdk#build");
  for (const platform of ["node", "web"]) {
    expect(graph.get("@tinycloud/" + platform + "-sdk-wasm#build").dependencies).toContain("@tinycloud/sdk-rs#build");
    expect(outputDirs("packages/sdk-rs")).toContain("packages/sdk-rs/" + platform + "-sdk-wasm");
  }
});

test("release filters, app directories and test prerequisites", () => {
  const packages = workspaces();
  const graph = plan(packages, "build", ["@tinycloud/cli...", "!@tinycloud/web-sdk"]);
  expect(graph.has("@tinycloud/sdk-rs#build")).toBe(true);
  expect(graph.has("@tinycloud/web-sdk#build")).toBe(false);
  expect(plan(packages, "build", ["./apps/web-sdk-example"]).has("@tinycloud/web-sdk#build")).toBe(true);
  expect(plan(packages, "test", ["@tinycloud/vfs"]).get("@tinycloud/vfs#test").dependencies).toEqual(["@tinycloud/vfs#build"]);
  expect(() => plan(packages, "build", ["typo"])).toThrow("Unknown workspace");
});

test("standalone browser modules cannot acquire a bare import through a chunk", () => temporary(dir => {
  for (const name of ["browser", "replica.worker", "kv-storage.worker"]) {
    writeFileSync(join(dir, name + ".js"), 'export * from "./chunk.js"');
  }
  const chunk = join(dir, "chunk.js");
  writeFileSync(chunk, '// import "comment"\nexport const ok = true');
  lintReplica(dir);
  for (const statement of ['import "@tinycloud/sdk-services/kv/replication/prefix"', 'export * from "other"', 'import("lazy")']) {
    writeFileSync(chunk, statement);
    expect(() => lintReplica(dir)).toThrow("standalone bundle imports");
  }
  writeFileSync(chunk, 'import "../outside.js"');
  expect(() => lintReplica(dir)).toThrow("outside replica dist");
}));

test("root tooling stays in devDependencies", () => {
  lintRoot({ devDependencies: { tool: "1" } });
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    expect(() => lintRoot({ [field]: { misplaced: "1" } })).toThrow("misplaced");
  }
});

test("a real Smithers cache repairs outputs, propagates edits and never caches tests or failures", () => temporary(dir => {
  const write = (file, contents) => writeFileSync(join(dir, file), contents);
  const read = file => readFileSync(join(dir, file), "utf8");
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "dir");
  cpSync(".github/scripts/run-private-tests.sh", join(dir, ".github/scripts/run-private-tests.sh"));
  cpSync("scripts/smithers", join(dir, "scripts/smithers"), { recursive: true });
  cpSync("scripts/smithers.mjs", join(dir, "scripts/smithers.mjs"));
  write("package.json", JSON.stringify({ private: true, workspaces: ["packages/*"] }));
  for (const path of ["bun.lock", "bunfig.toml", "tsconfig.base.json", ".eslintrc"]) write(path, "");
  for (const name of ["base", "consumer", "unrelated", "web-sdk"]) {
    const pkg = "packages/" + name;
    mkdirSync(join(dir, pkg), { recursive: true });
    write(pkg + "/package.json", JSON.stringify({
      name: name === "web-sdk" ? "@tinycloud/web-sdk" : name, version: "1.0.0",
      dependencies: name === "consumer" ? { base: "workspace:*" } : {},
      scripts: {
        build: "mkdir -p dist && cp input dist/output && echo " + name + " >> ../../runs",
        test: "echo test >> ../../runs",
        "build:coordinationos-vendor": "mkdir -p dist/vendor && cp dist/output dist/vendor/bundle && echo final > dist/types.d.ts && echo vendor >> ../../runs",
      },
    }));
    write(pkg + "/input", name);
  }
  function run(command = "build", success = true) {
    const result = Bun.spawnSync([process.execPath, "scripts/smithers.mjs", ...command.split(" ")], { cwd: dir });
    if (success && result.exitCode) throw Error(result.stderr.toString());
    expect(result.exitCode === 0).toBe(success);
  }
  run();
  write("runs", "");
  write("packages/base/dist/output", "tampered");
  write("packages/base/dist/stale", "stale");
  rmSync(join(dir, "packages/consumer/dist"), { recursive: true });
  run();
  expect(read("runs")).toBe("");
  expect(read("packages/base/dist/output")).toBe("base");
  expect(read("packages/consumer/dist/output")).toBe("consumer");
  expect(() => read("packages/base/dist/stale")).toThrow();
  write("packages/base/input", "edited");
  run();
  expect(read("runs")).toBe("base\nconsumer\n");
  run("build --with-vendor");
  write("runs", "");
  write("packages/web-sdk/dist/vendor/bundle", "tampered");
  run("build --with-vendor");
  expect(read("packages/web-sdk/dist/vendor/bundle")).toBe("web-sdk");
  expect(read("packages/web-sdk/dist/types.d.ts")).toBe("final\n");
  expect(read("runs")).toBe("");
  write("packages/web-sdk/input", "changed");
  run("build --with-vendor");
  expect(read("runs")).toBe("web-sdk\nvendor\n");
  expect(read("packages/web-sdk/dist/vendor/bundle")).toBe("changed");

  const lock = version => JSON.stringify({
    lockfileVersion: 1, configVersion: 0,
    workspaces: { "packages/base": { name: "base", version } },
    packages: { base: ["base@workspace:packages/base"] },
  });
  write("bun.lock", lock("1.0.0"));
  run();
  write("runs", "");
  write("bun.lock", lock("1.1.0"));
  const manifest = "packages/base/package.json";
  write(manifest, JSON.stringify({ ...JSON.parse(read(manifest)), version: "1.1.0" }));
  run();
  expect(read("runs")).toBe("base\nconsumer\n");
  write("runs", "");
  const thirdParty = JSON.parse(lock("1.1.0"));
  thirdParty.packages.library = ["library@2.0.0"];
  write("bun.lock", JSON.stringify(thirdParty));
  run();
  expect(read("runs").trim().split("\n").sort()).toEqual(["base", "consumer", "unrelated", "web-sdk"]);
  run("test");
  run("test");
  expect(read("runs").match(/test/g)).toHaveLength(8);
  rmSync(join(dir, "packages/base/input"));
  run("build", false);
  run("build", false);
}), 30000);


test("type edges, barrels, cycles, computed imports and deletes", async () => {
  const root = mkdtempSync(join(tmpdir(), "sdk-imports-"));
  try {
    mkdirSync(root + "/src");
    mkdirSync(root + "/tests");
    const write = (file, text) => writeFileSync(root + "/" + file, text);
    write("src/type.ts", "export type X = string");
    write("src/index.ts", 'export type { X } from "./type.js"; export * from "./cycle";');
    write("src/cycle.ts", 'export * from "./index"');
    write("tests/first.ts", 'import type { X } from "../src/index"');
    write("tests/second.ts", 'const other = "unrelated"');
    write("tests/third.ts", 'await import(variable)');
    write("tests/fourth.ts", 'await import("../src/type")');
    const tests = ["first", "second", "third", "fourth"].map(name => root + "/tests/" + name + ".ts");
    expect(await impacted(tests, [root + "/src/type.ts"], root)).toEqual([tests[0], tests[2], tests[3]]);
    expect(await impacted(tests, [tests[1]], root)).toEqual([tests[1], tests[2]]);
    expect(await impacted(tests, [root + "/src/missing.ts"], root)).toEqual(tests);
    expect(await impacted(tests, ["bun.lock"], root)).toEqual(tests);
    expect(await impacted(tests, [], root)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("changed test modules reach callers and computed readers", async () => {
  const root = mkdtempSync(join(tmpdir(), "sdk-callers-"));
  try {
    mkdirSync(root + "/tests");
    const tests = ["shared", "importer", "reader", "other"].map(name => root + "/tests/" + name + ".test.ts");
    writeFileSync(tests[0], "export const value = 1");
    writeFileSync(tests[1], 'import { value } from "./shared.test.ts?fresh"');
    writeFileSync(tests[2], 'import { readFileSync as read } from "node:fs"; read(process.env.INPUT)');
    writeFileSync(tests[3], 'const url = new URL("https://example.org"); let uninitialized: string;');
    expect(await impacted(tests, [tests[0]], root)).toEqual(tests.slice(0, 3));
    expect(await impacted(tests, [".github/release-scope.json"], root)).toEqual([tests[2]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the warm syntax cache follows path aliases, new resolutions and changed imports", () => temporary(dir => {
  const root = "packages/web-sdk";
  const write = (path, text) => writeFileSync(join(dir, root, path), text);
  mkdirSync(join(dir, root, "src"), { recursive: true });
  mkdirSync(join(dir, root, "tests"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ workspaces: [root] }));
  write("package.json", JSON.stringify({ name: "@tinycloud/web-sdk" }));
  const config = target => write("tsconfig.json", JSON.stringify({
    compilerOptions: { paths: { "@lib/*": ["./src/" + target + "/*"] } },
  }));
  for (const target of ["a", "b"]) {
    mkdirSync(join(dir, root, "src", target));
    write("src/" + target + "/leaf.ts", "export const leaf = 1");
  }
  const tests = ["first", "second"].map(name => root + "/tests/" + name + ".test.ts");
  write("tests/first.test.ts", 'import "@lib/leaf"');
  write("tests/second.test.ts", "export {}");
  const adapter = JSON.stringify(resolve("scripts/smithers/impact.mjs"));
  const selected = () => {
    const result = Bun.spawnSync([process.execPath, "-e",
      'import { impacted } from ' + adapter + ';console.log(JSON.stringify(await impacted(' +
        JSON.stringify(tests) + ', ["packages/web-sdk/src/a/leaf.ts"])))'], { cwd: dir });
    if (result.exitCode) throw Error(result.stderr.toString());
    return JSON.parse(result.stdout.toString());
  };
  config("a");
  expect(selected()).toEqual([tests[0]]);
  const cache = join(dir, ".smithers-cache/web-syntax.json");
  expect(JSON.parse(readFileSync(cache, "utf8")).digest).toBeString();
  config("b");
  expect(selected()).toEqual([]);
  write("tests/second.test.ts", 'export * from "../src/a/leaf.js"');
  expect(selected()).toEqual([tests[1]]);
  writeFileSync(cache, "truncated");
  expect(selected()).toEqual([tests[1]]);
}), 15000);

test("worker shards are disjoint, deterministic and exhaustive", () => {
  const files = Array.from({ length: 153 }, (_, i) => String(i));
  const assigned = Array.from({ length: 12 }, (_, i) => shard(files, (i + 1) + "/12", Number));
  expect(assigned.flat().sort()).toEqual([...files].sort());
  expect(shard([...files].reverse(), "3/12", Number)).toEqual(assigned[2]);
  expect(() => shard(files, "0/5", Number)).toThrow("Invalid shard");
});

test("only isolated Bun test modules can be omitted from a tsup build", async () => {
  const { testModule, canReachTests } = await import("./tsup.mjs");
  expect(testModule('import { test } from "bun:test"; test("x", () => {});')).toBe(true);
  expect(testModule('// import { test } from "bun:test"')).toBe(false);
  expect(testModule('import "bun:test"; declare global { interface Window { extra: string } }')).toBe(false);
  expect(canReachTests('export type { T } from "./feature.test"')).toBe(true);
  expect(canReachTests('await import(variable)')).toBe(true);
});

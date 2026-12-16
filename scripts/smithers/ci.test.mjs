import { expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { ciPlan, verify } from "./ci.mjs";
import { plan, usesWebSurface, webSurface, workspaces } from "./graph.mjs";

test("the ci CLI includes every workspace check and rejects partial filters", () => {
  function planFor(...args) {
    return Bun.spawnSync([process.execPath, "scripts/smithers.mjs", ...args, "--dry-run"]);
  }
  const ordinary = JSON.parse(planFor("check").stdout.toString());
  const ci = JSON.parse(planFor("ci").stdout.toString());
  const web = "@tinycloud/web-sdk#build";
  const vendor = web + ":coordinationos-vendor";
  expect(ci.filter(task => !task.label.startsWith("ci#") && task.label !== vendor)).toEqual(
    ordinary.map(task => ({ ...task, dependencies: task.dependencies.map(dep => dep === web ? vendor : dep) })));
  expect(ci.find(task => task.label === vendor).dependencies).toEqual([web]);
  expect(planFor("ci", "--filter=@tinycloud/cli").exitCode).not.toBe(0);
});

test("a real tsup feed edit reaches the CLI through Core but leaves the Web bundle reusable", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smithers-feed-"));
  const write = (path, data) => writeFileSync(join(cwd, path), data);
  try {
    symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
    cpSync("scripts/smithers", join(cwd, "scripts/smithers"), { recursive: true });
    cpSync("scripts/smithers.mjs", join(cwd, "scripts/smithers.mjs"));
    write("package.json", JSON.stringify({ private: true, workspaces: ["packages/*"] }));
    for (const path of ["bun.lock", "bunfig.toml", "tsconfig.base.json"]) write(path, path.endsWith(".toml") ? "" : "{}");
    for (const [name, dependency] of [["sdk-services"], ["sdk-core", "sdk-services"], ["cli", "sdk-core"], ["web-sdk", "sdk-core"]]) {
      mkdirSync(join(cwd, "packages", name, "src"), { recursive: true });
      write("packages/" + name + "/package.json", JSON.stringify({
        name, dependencies: dependency ? { [dependency]: "workspace:*" } : {},
        scripts: { build: dependency ? "mkdir -p dist && echo ok > dist/out" : "tsup" },
      }));
    }
    const root = "packages/sdk-services/";
    mkdirSync(join(cwd, root, "src/feed"));
    write(root + "tsup.config.ts", 'export default {entry:{index:"src/index.ts","feed/index":"src/feed/index.ts"},format:["esm"]}');
    write(root + "src/index.ts", "export const n = 1");
    const run = n => {
      write(root + "src/feed/index.ts", "export const n = " + n);
      const result = Bun.spawnSync([process.execPath, "scripts/smithers.mjs", "build"], { cwd });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      return [...result.stdout.toString().matchAll(/^\[smithers\] run (.+)#build$/gm)].map(m => m[1]).sort();
    };
    const all = ["cli", "sdk-core", "sdk-services", "web-sdk"];
    expect(run(1)).toEqual(all);
    expect(run(2)).toEqual(["cli", "sdk-services"]);
    write(root + "src/index.ts", "export const n = 2");
    expect(run(3)).toEqual(all);
    write("packages/sdk-core/src/read.ts", 'import "@tinycloud/sdk-services/feed";');
    expect(run(4)).toEqual(all);
    expect(run(5)).toEqual(all);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 30000);

test("the combined gate has the same checks and no test filtering", async () => {
  const graph = plan(workspaces(), "check");
  const vendor = "@tinycloud/web-sdk#build:coordinationos-vendor";
  graph.set(vendor, { label: vendor, dependencies: ["@tinycloud/web-sdk#build"] });
  const checks = ciPlan(graph, "HEAD^");
  expect([...checks.keys()].sort()).toEqual(["ci#cli", "ci#exports", "ci#node-floor", "ci#reference", "ci#web"]);
  expect(graph.get("ci#web").dependencies).toEqual([vendor, "ci#exports"]);
  expect(graph.get("ci#exports").dependencies).toEqual([vendor]);
  expect(graph.get("ci#cli").dependencies).toEqual(["@tinycloud/cli#build"]);
  expect(checks.get("ci#web")[0]).toContain("--base=HEAD^");
  expect(checks.get("ci#web")[0]).not.toContain("--affected");
  expect(() => ciPlan(new Map(), "HEAD")).toThrow("Missing prerequisite");
  await expect(verify("probe", [[process.execPath, "-e", "process.exit(2)"]])).rejects.toThrow("probe failed");
});

test("only declared consumers can omit independent entries, preserving shared files and declarations", () => {
  const dir = mkdtempSync(join(tmpdir(), "smithers-entry-"));
  try {
    const src = join(dir, "consumer.ts");
    const inputs = { [src]: "hash" };
    writeFileSync(src, 'import "@tinycloud/sdk-services/kv";');
    expect(usesWebSurface("packages/web-sdk", inputs)).toBe(true);
    expect(usesWebSurface("packages/cli", inputs)).toBe(false);
    for (const specifier of ["@tinycloud/sdk-services/feed", "../sdk-services/src/feed/store", "@tinycloud/sdk-services/secrets/migrate"]) {
      writeFileSync(src, 'import("' + specifier + '")');
      expect(usesWebSurface("packages/web-sdk", inputs)).toBe(false);
    }
    for (const code of ['import(name)', 'require("@tinycloud/sdk-services/" + name)', 'import.meta.glob("*")']) {
      writeFileSync(src, code);
      expect(usesWebSurface("packages/web-sdk", inputs)).toBe(false);
    }
    const entries = ["index.js", "feed/index.cjs", "secrets/migrate.d.ts", "types-shared.d.ts"].map(path => ({ path, kind: "file" }));
    const manifest = { outDir: "packages/sdk-services/dist", entries };
    const keep = { "packages/sdk-services/src/kv/replication/index.ts": "hash" };
    const result = webSurface({ ...keep, "packages/sdk-services/src/feed/store.ts": "edit" }, [manifest]);
    expect(result).toEqual({ inputs: keep, entries: [entries[0], entries[2], entries[3]] });
    expect(manifest.entries).toHaveLength(4);
    expect(webSurface({}, [{ ...manifest, entries: [{ kind: "link" }] }])).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parallel test files get distinct temporary homes and leave none behind", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smithers-homes-"));
  try {
    const web = join(cwd, "packages/web-sdk");
    mkdirSync(join(web, "tests"), { recursive: true });
    for (const name of ["first", "second", "third", "fourth"]) {
      writeFileSync(join(web, "tests", name + ".test.ts"), `
        import { test, expect } from "bun:test";
        import { writeFileSync } from "node:fs";
        test("home", () => {
          const { HOME, USERPROFILE, TC_HOME } = process.env;
          expect(USERPROFILE).toBe(HOME);
          expect(TC_HOME).toBe(HOME);
          writeFileSync("${name}.txt", JSON.stringify([HOME, process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH]));
        });
      `);
    }
    const result = Bun.spawnSync([process.execPath, resolve("scripts/smithers/web-tests.mjs"),
      "--prebuilt", "--jobs=2", "--order=baseline"], { cwd });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const paths = ["first", "second", "third", "fourth"].map(name => JSON.parse(readFileSync(join(web, name + ".txt"), "utf8")));
    const homes = paths.map(([home]) => home);
    const cache = paths[0][1];
    expect(cache).toContain("tinycloud-bun-compile.");
    expect(paths[1][1]).toBe(cache);
    expect(homes).not.toContain(cache);
    expect(existsSync(cache)).toBe(false);
    expect(new Set(homes).size).toBe(4);
    for (const home of homes) expect(existsSync(home)).toBe(false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("split Webpack builds keep all files, emit declarations once and report type errors", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smithers-webpack-"));
  const write = (file, text) => writeFileSync(join(cwd, file), text);
  try {
    symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
    write("package.json", JSON.stringify({ private: true }));
    write("tsconfig.json", JSON.stringify({
      include: ["src/*.ts"], compilerOptions: {
        target: "ES2020", module: "ESNext", declaration: true, declarationMap: true,
        types: [], skipLibCheck: true, outDir: "dist",
      },
    }));
    mkdirSync(join(cwd, "src"));
    write("src/index.ts", "export const n: number = 1");
    write("src/other.ts", "export const value: number = 2");
    write("webpack.config.cjs", `
      const path = require("node:path");
      module.exports = ["index.cjs", "index.mjs", "other.cjs", "other.mjs"].map(filename => ({
        plugins: [], entry: "./src/" + filename.split(".")[0] + ".ts",
        output: { path: path.resolve("dist"), filename },
        module: { rules: [{ test: /\\.ts$/, use: "ts-loader" }] },
      }));
    `);
    const stage = join(cwd, "stage");
    const build = group => Bun.spawnSync(["node", require.resolve("webpack/bin/webpack.js"),
      "--mode", "production", "--config", resolve("scripts/smithers/webpack.cjs"), "--env", "group=" + group],
      { cwd, env: { ...process.env, NODE_ENV: "production", SMITHERS_VENDOR_STAGE: stage } });
    const run = group => {
      const result = build(group);
      expect(result.exitCode, result.stderr.toString() + result.stdout.toString()).toBe(0);
    };
    write("webpack.coordinationos-vendor.config.cjs", `
      const config = require("./webpack.config.cjs")[0];
      config.output.path = require("node:path").resolve("dist/vendor");
      module.exports = config;
    `);
    run("vendor");
    expect(existsSync(join(stage, "vendor/index.cjs"))).toBe(true);
    expect(existsSync(join(stage, "index.d.ts"))).toBe(true);
    expect(existsSync(join(cwd, "dist/index.d.ts"))).toBe(false);
    expect(existsSync(join(cwd, "dist/vendor/index.cjs"))).toBe(false);
    run("other");
    expect(existsSync(join(cwd, "dist/index.d.ts"))).toBe(false);
    run("cjs");
    run("esm");
    const snapshot = () => Object.fromEntries([...new Bun.Glob("dist/*").scanSync(cwd)].map(file =>
      [file, readFileSync(join(cwd, file), "utf8")]));
    const split = snapshot();
    expect(Object.keys(split)).toHaveLength(8);
    rmSync(join(cwd, "dist"), { recursive: true });
    run("all");
    expect(snapshot()).toEqual(split);
    write("src/other.ts", 'export const value: number = "type error"');
    const error = build("all");
    expect(error.exitCode).not.toBe(0);
    expect(error.stdout.toString() + error.stderr.toString()).toContain("TS2322");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 60000);

test("offline receipts require the same environment, fixture, build and test input and never cover integrations", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smithers-offline-"));
  try {
    const web = join(cwd, "packages/web-sdk");
    mkdirSync(join(web, "tests"), { recursive: true });
    mkdirSync(join(cwd, "packages/operations/test-support"), { recursive: true });
    mkdirSync(join(cwd, "scripts/smithers"), { recursive: true });
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ workspaces: ["packages/web-sdk"] }));
    writeFileSync(join(web, "package.json"), JSON.stringify({ name: "@tinycloud/web-sdk" }));
    const fixture = join(web, "tests/fixture.txt");
    writeFileSync(fixture, "expected");
    const ordinary = 'import {test,expect} from "bun:test"; test("offline",async()=>expect(await Bun.file("tests/fixture.txt").text()).toBe("expected"));';
    for (const name of ["one", "two", "remote.integration"]) {
      writeFileSync(join(web, "tests", name + ".test.ts"), ordinary);
    }
    function run(key = "one", env = "local") {
      const args = ["--prebuilt", "--jobs=2", "--order=baseline"];
      if (key) args.push("--offline-key=" + key);
      const child = Bun.spawnSync([process.execPath, resolve("scripts/smithers/web-tests.mjs"), ...args],
        { cwd, env: { ...process.env, TEST_STAGE: env } });
      return { code: child.exitCode, log: child.stdout.toString() };
    }
    expect(run().log).not.toContain("REUSED ");
    const warm = run();
    expect(warm.code).toBe(0);
    expect(warm.log.match(/^REUSED /gm)).toHaveLength(2);
    expect(warm.log).toContain("PASS packages/web-sdk/tests/remote.integration.test.ts");
    expect(warm.log).toContain('Web SDK cases {"pass":3,"skip":0,"fail":0}');
    expect(run("").log).not.toContain("REUSED ");
    expect(run("two").log).not.toContain("REUSED ");
    expect(run("two", "changed").log).not.toContain("REUSED ");
    writeFileSync(join(cwd, ".smithers-cache/web-success.json"), "{");
    expect(run().log).not.toContain("REUSED ");
    writeFileSync(fixture, "changed");
    const broken = run();
    expect(broken.code).toBe(1);
    expect(broken.log).not.toContain("REUSED ");
    writeFileSync(fixture, "expected");
    writeFileSync(join(web, "tests/one.test.ts"), ordinary.replace("expected", "wrong"));
    expect(run().code).toBe(1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 30000);

test("incremental declaration bundles repair missing outputs, check types and remove obsolete source", () => {
  const root = mkdtempSync(join(tmpdir(), "smithers-emit-"));
  const cwd = join(root, "packages/sdk-core");
  const write = (file, text) => writeFileSync(join(cwd, file), text);
  const cache = join(root, ".smithers-cache/declarations/sdk-core");
  const build = () => Bun.spawnSync([process.execPath, resolve("scripts/smithers/declarations.mjs")], { cwd });
  const run = () => {
    const result = build();
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return readFileSync(join(cwd, "dist/index.d.ts"), "utf8");
  };
  try {
    symlinkSync(resolve("node_modules"), join(root, "node_modules"), "dir");
    mkdirSync(join(cwd, "src"), { recursive: true });
    write("package.json", JSON.stringify({ name: "probe", type: "module", scripts: { build: "tsup" } }));
    write("tsconfig.json", JSON.stringify({ include: ["src"], compilerOptions: {
      target: "ES2020", module: "ESNext", moduleResolution: "bundler", types: [], skipLibCheck: true, strict: true,
    } }));
    write("tsup.config.ts", 'export default { entry: ["src/index.ts"], format: ["esm","cjs"], clean: true, dts: true }');
    write("src/index.ts", 'export { value } from "./value"');
    write("src/value.ts", "export const value: string = 'a'");
    expect(run()).toContain("value: string");
    rmSync(join(cache, "value.d.ts"));
    expect(run()).toContain("value: string");
    writeFileSync(join(cache, "state.tsbuildinfo"), "broken");
    write("src/value.ts", "export const value: number = 1");
    expect(run()).toContain("value: number");
    write("src/value.ts", "export const value: number = 'wrong'");
    const failed = build();
    expect(failed.exitCode).not.toBe(0);
    expect(failed.stderr.toString()).toContain("TS2322");
    write("src/index.ts", "export const different = 2");
    rmSync(join(cwd, "src/value.ts"));
    expect(run()).toContain("different");
    expect(existsSync(join(cache, "value.d.ts"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

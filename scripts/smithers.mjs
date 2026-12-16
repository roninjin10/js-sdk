import { readFileSync, readdirSync, existsSync, rmSync, mkdtempSync, cpSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { availableParallelism, tmpdir } from "node:os";
import { ciPlan, verify } from "./smithers/ci.mjs";
import { workspaces, plan, outputDirs, usesWebSurface, webSurface } from "./smithers/graph.mjs";
import { testModule, canReachTests } from "./smithers/tsup.mjs";
import { checkEdits } from "./smithers/impact.mjs";
import { lintRoot, lintReplica } from "./smithers/lint.mjs";

const root = process.cwd();
const cacheDirectory = ".smithers-cache";
const { values, positionals: [action, ...extra] } = parseArgs({
  args: process.argv.slice(2), allowPositionals: true,
  options: { incremental: { type: "boolean" }, base: { type: "string", default: "HEAD" }, "with-vendor": { type: "boolean" }, filter: { type: "string", multiple: true }, jobs: { type: "string", default: "10" }, force: { type: "boolean" }, "dry-run": { type: "boolean" } },
});
const ci = action === "ci";
if (values.incremental && !ci) throw Error("--incremental requires ci");
// Release builds never select the faster CI compiler or its cached outputs.
const incremental = !!values.incremental;
process.env.SMITHERS_CI_MINIFY = incremental ? "1" : "0";
const command = ci ? "check" : action;
if (ci && values.filter) throw Error("ci requires the complete workspace");
if (extra.length || !["build", "check", "lint", "dev", "test", "doc", "doc:documenter"].includes(command)) {
  throw Error("Expected ci, build, check, lint, dev, test, doc or doc:documenter");
}
const jobs = Number(values.jobs);
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 128) throw Error("Expected --jobs=1..128");
const packages = workspaces();
const targets = plan(packages, command, values.filter);
const web = targets.get("@tinycloud/web-sdk#build");
const vendorTask = "build:coordinationos-vendor";
if (ci || values["with-vendor"]) {
  if (!web?.pkg.scripts[vendorTask] || !["check", "build"].includes(command)) {
    throw Error("--with-vendor requires a Web SDK build");
  }
  const label = web.pkg.name + "#" + vendorTask;
  targets.set(label, { ...web, label, task: vendorTask, dependencies: [web.label] });
}
// The vendor webpack config emits some declarations into its parent.
// Serialize readers of dist with the vendor publication, including restores.
// This ordering constraint is separate from the package dependency keys.
const vendorLabel = web?.label + ":coordinationos-vendor";
const checks = ci ? ciPlan(targets, values.base) : new Map();
const schedulePlan = [...targets.values()].map(target =>
  targets.has(vendorLabel) && target.label !== vendorLabel && target.dependencies.includes(web.label)
    ? { ...target, dependencies: target.dependencies.map(dep => dep === web.label ? vendorLabel : dep) }
    : target);
if (values["dry-run"]) {
  console.log(JSON.stringify(schedulePlan.map(({ label, dependencies }) => ({ label, dependencies })), null, 2));
  process.exit(0);
}

if (command === "check" || command === "lint") lintRoot(await Bun.file("package.json").json());
if (command === "check" && existsSync(".git")) await checkEdits();

const hash = bytes => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
const digest = path => hash(readFileSync(path));
const inputs = pkg => {
  const files = {};
  let explicitEntries = pkg.scripts.build?.startsWith("tsup") && existsSync(pkg.dir + "/tsup.config.ts");
  const tests = [];
  const exclude = new Set([...outputDirs(pkg.dir), ...[...packages.values()].map(p => p.dir)]);
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = dir + "/" + entry.name;
      if (exclude.has(path) || ["node_modules", ".turbo", ".git"].includes(entry.name)) continue;
      if (entry.isDirectory()) { walk(path); continue; }
      if (explicitEntries && path.startsWith(pkg.dir + "/test-fixtures/")) tests.push(path);
      const bytes = readFileSync(path);
      files[path] = hash(bytes);
      if (!explicitEntries || !/\.[cm]?[jt]sx?$/.test(path)) continue;
      if (path.endsWith(".test.ts") && testModule(bytes.toString())) tests.push(path);
      else if (canReachTests(bytes.toString()) ||
          (path.endsWith("/tsup.config.ts") && /\.test\.|\*\*/.test(bytes.toString()))) explicitEntries = false;
    }
  }
  // Webpack and ESLint only consume src. Browser tests run in their own job.
  if (pkg.dir === "packages/web-sdk") {
    exclude.add("packages/web-sdk/tests");
    exclude.add("packages/web-sdk/e2e");
  }
  walk(pkg.dir);
  if (explicitEntries) for (const path of tests) delete files[path];
  return files;
};
async function version(cmd) {
  const child = Bun.spawn([cmd, "--version"], { stdout: "pipe", stderr: "inherit" });
  if (await child.exited) throw Error("Cannot determine " + cmd + " version");
  return (await new Response(child.stdout).text()).trim();
}
const tools = targets.has("@tinycloud/sdk-rs#build") ? ["node", "rustc", "cargo", "wasm-pack"] : ["node"];
// Tree-shake the CLI in memory while probing the toolchain. Avoid loading the
// entire CLI dependency graph on every edit or executing a cached JS file.
const [versions, bundle] = await Promise.all([
  Promise.all(tools.map(version)),
  Bun.build({ entrypoints: ["scripts/smithers/runtime.mjs"], target: "bun" }),
]);
if (!bundle.success) throw new AggregateError(bundle.logs, "Could not load Smithers");
const {
  schedule, keyOf, openCache, captureOutDir, decodeManifest, materializeManifest,
  treeMatchesManifest, verifyManifestBlobs,
} = await import(URL.createObjectURL(bundle.outputs[0]));
const env = pattern => Object.fromEntries(Object.entries(process.env).filter(([name]) => pattern.test(name)));
const environment = env(/^(NODE_OPTIONS|NODE_ENV|CI|SOURCE_DATE_EPOCH)$/);
const files = [
  "package.json", "bunfig.toml", "tsconfig.base.json",
  "scripts/smithers.mjs", "scripts/smithers/graph.mjs", "scripts/smithers/runtime.mjs", "scripts/smithers/tsup.mjs",
  "scripts/smithers/webpack.cjs", "scripts/smithers/native.cjs", "scripts/smithers/emit.cjs", "scripts/smithers/declarations.mjs", "scripts/smithers/precompiled.cjs",
];
// Bun mirrors local package versions in workspaces. The package manifest
// already keys the owning target and its consumers. Keep all resolution,
// integrity, configuration and third-party changes global.
function lockDigest() {
  const raw = readFileSync("bun.lock", "utf8");
  let lock;
  try { lock = Bun.JSONC.parse(raw); } catch { return hash(raw); }
  if (lock?.lockfileVersion !== 1 || lock.configVersion !== 0 || !lock.packages) return hash(raw);
  for (const { name, dir } of packages.values()) {
    const entry = lock.workspaces?.[dir];
    if (!entry || entry.name !== name || lock.packages[name]?.[0] !== name + "@workspace:" + dir) continue;
    const manifest = JSON.parse(readFileSync(dir + "/package.json", "utf8"));
    if (typeof entry.version === "string" && entry.version === manifest.version) delete entry.version;
  }
  return hash(JSON.stringify(lock));
}

const shared = {
  lock: lockDigest(),
  bun: Bun.version, node: versions[0], platform: process.platform, arch: process.arch, environment,
  files: Object.fromEntries(files.map(path => [path, digest(path)])),
};
// Keep the full dependency identity for non-Web consumers, even when a
// producer in the middle of the graph used only a subset of the entries.
const keys = new Map();
const interfaces = new Map();

const consumed = new Set([...targets.values()].flatMap(t => t.dependencies));
const cache = await openCache({ workspaceRoot: root, cacheDirectory });
let hits = 0, ran = 0, restored = 0;
let stagedVendor;

async function restore(key, dirs) {
  const record = await cache.get(key);
  if (!Array.isArray(record?.output) || record.output.length !== dirs.length) return false;
  const changed = [];
  for (const [i, dir] of dirs.entries()) {
    const tree = decodeManifest(record.output[i]);
    if (tree?.outDir !== dir) return false;
    if (await treeMatchesManifest(root, tree)) {
      if (await verifyManifestBlobs(root, cacheDirectory, tree)) return false;
      changed.push(tree);
    }
  }
  for (const tree of changed) await materializeManifest(root, cacheDirectory, tree);
  if (changed.length) restored++;
  return record.output;
}

function nativeTsup(pkg) {
  return incremental && /^tsup(?: --entry [a-z0-9./-]+)*$/.test(pkg.scripts.build) &&
    !pkg.scripts.prebuild && !pkg.scripts.postbuild;
}

async function execute(label) {
  if (checks.has(label)) {
    const commands = checks.get(label);
    if (incremental && !values.force && !process.env.BUILD_PATH && !process.env.ANALYZE) {
      if (label === "ci#cli" || label === "ci#reference") {
        const inputsForCheck = label === "ci#cli"
          ? { smoke: digest(".github/scripts/cli-node20-smoke.mjs") }
          : inputs(packages.get("@tinycloud/manage-key-reference-clients"));
        const layers = targets.get(label).dependencies.map(dep => keys.get(dep));
        const runtime = hash(JSON.stringify([root, Bun.revision, Object.entries(process.env).sort()]));
        const key = keyOf({ body: { label, shared, commands, runtime }, inputs: inputsForCheck, layers, capabilities: [] });
        const record = await cache.get(key);
        if (record?.key === key && record.label === label && record.exitOk && record.target === "Shell.Test") {
          console.log("[smithers] verified " + label);
          return;
        }
        await verify(label, commands);
        await cache.put(key, { label, key, target: "Shell.Test", exitOk: true, output: [], storedAt: new Date().toISOString() }, { shared: false });
        return;
      }
      if (label === "ci#web") {
        // Key on the complete dependency graph, including the vendor build.
        const key = keyOf({ body: { label, shared }, inputs: {}, layers: [keys.get(vendorLabel)], capabilities: [] });
        commands[0].push("--offline-key=" + key);
      }
      if (label === "ci#node-floor") commands[1].unshift("env", "SMITHERS_FLOOR_CACHE=" + cacheDirectory);
    }
    return verify(label, commands);
  }
  const { pkg, task, dependencies } = targets.get(label);
  if (!pkg.scripts[task] && !consumed.has(label)) return;
  // The vendor target inherits the Web SDK source, webpack config,
  // build scripts and transitive package keys via its build dependency.
  const source = task === vendorTask ? {} : inputs(pkg);
  if (incremental && pkg.dir === "packages/web-sdk" && !nativeWeb(pkg)) throw Error("Review Web build scripts before using --incremental");
  if (task === "build" && nativeTsup(pkg)) source.tsupRuntime = "bun";
  if (task === "lint") source.eslint = digest(".eslintrc");
  if (pkg.dir === "packages/sdk-rs") {
    for (const path of ["Cargo.lock", "Cargo.toml", "scripts/setup.sh"]) source[path] = digest(path);
    source.tools = versions;
    source.env = env(/^(BUILD_SETUP_ENABLED|RUSTFLAGS|RUSTUP_TOOLCHAIN|CARGO_PROFILE_.*|CARGO_TARGET_.*|CARGO_ENCODED_RUSTFLAGS|RUSTC_.*)$/);
  }
  if (pkg.dir.startsWith("apps/")) {
    source.env = env(/^(REACT_APP_.*|BROWSERSLIST_ENV|PUBLIC_URL|BUILD_PATH|INLINE_RUNTIME_CHUNK|IMAGE_INLINE_SIZE_LIMIT|DISABLE_ESLINT_PLUGIN|ESLINT_NO_DEV_ERRORS|TSC_COMPILE_ON_ERROR)$/);
  }
  if (task === "build" && ["packages/web-sdk", "apps/openkey-example"].includes(pkg.dir)) {
    source.nativeMinifier = incremental;
  }
  const full = dependencies.map(dep => keys.get(dep));
  const layers = dependencies.some(dep => interfaces.has(dep)) && usesWebSurface(pkg.dir, source)
    ? dependencies.map(dep => interfaces.get(dep) ?? keys.get(dep)) : full;
  const direct = layers === full;
  const key = keyOf({ body: { label, shared }, inputs: source, layers, capabilities: [] });
  keys.set(label, direct ? key : keyOf({ body: { label, shared }, inputs: source, layers: full, capabilities: [] }));
  if (!direct) interfaces.set(label, key);
  if (!pkg.scripts[task]) return;
  // A vendor hit must restore the final declarations as well as the bundle.
  const dirs = task === vendorTask || task === "build" ? outputDirs(pkg.dir) : [];
  const cacheable = ["build", "lint", vendorTask].includes(task) && !process.env.BUILD_PATH && !process.env.ANALYZE;
  let output = cacheable && !values.force && await restore(key, dirs);
  if (output) hits++;
  else output = await runScript(label, pkg, task, dirs, cacheable, key);

  // Consumers can import sibling src files directly, or bundle transitive
  // dependencies. Keep both in the key alongside the exact output manifests.
  // A fixture edit still runs its own tsup build, but if its output is
  // identical, downstream builds do not need to repeat the work.
  if (output && consumed.has(label) && task === "build" && pkg.scripts.build.startsWith("tsup")) {
    const visible = Object.fromEntries(Object.entries(source).filter(([path]) =>
      !/^(test-fixtures|test|tests|docs)\//.test(path.slice(pkg.dir.length + 1))));
    keys.set(label, keyOf({ body: { label, output }, inputs: visible, layers: full, capabilities: [] }));
    if (!direct) interfaces.set(label, keyOf({ body: { label, output }, inputs: visible, layers, capabilities: [] }));
    if (pkg.dir === "packages/sdk-services") {
      const subset = webSurface(visible, output);
      if (subset) interfaces.set(label, keyOf({
        body: { label, entries: subset.entries }, inputs: subset.inputs, layers, capabilities: [],
      }));
    }
  }
  if (label === "@tinycloud/replica#build" && ["check", "lint"].includes(command)) lintReplica();
}

function nativeWeb(pkg) {
  return !pkg.scripts.prebuild && !pkg.scripts.postbuild &&
    pkg.scripts.build === "rimraf dist && cross-env NODE_ENV=production webpack --mode production --config webpack.config.cjs" &&
    !pkg.scripts["pre" + vendorTask] && !pkg.scripts["post" + vendorTask] &&
    pkg.scripts[vendorTask] === "rimraf dist/vendor && cross-env NODE_ENV=production webpack --mode production --config webpack.coordinationos-vendor.config.cjs && bun scripts/build-coordinationos-vendor.ts";
}

async function emitWeb(options, label) {
  options.env = { ...process.env, NODE_ENV: "production",
    SMITHERS_EMIT: join(root, cacheDirectory, "web-emit"),
    SMITHERS_WEB_VERSION: hash(JSON.stringify(shared)) };
  rmSync(options.env.SMITHERS_EMIT, { recursive: true, force: true });
  if (await Bun.spawn(["bun", root + "/scripts/smithers/emit.cjs"], options).exited !== 0) throw Error(label + " failed");
}

async function compileVendor(options) {
  const child = Bun.spawn(["bun", "run", "webpack", "--mode", "production", "--config",
    root + "/scripts/smithers/webpack.cjs", "--env", "group=vendor"], {
    ...options, env: { ...options.env, SMITHERS_VENDOR_STAGE: stagedVendor },
  });
  if (await child.exited !== 0) throw Error("Vendor build failed");
}

async function runScript(label, pkg, task, dirs, cacheable, key) {
  console.log("[smithers] run " + label);
  ran++;
  // tsc and rollup leave obsolete files after a source deletion.
  if (task === "build" && ["packages/courier", "packages/courier-channels", "tests/sdk-services",
    "packages/sdk-rs/packages/node", "packages/sdk-rs/packages/web"].includes(pkg.dir)) {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  }
  const options = { cwd: pkg.dir, stdout: "inherit", stderr: "inherit", stdin: "inherit" };
  if (pkg.dir === "packages/web-sdk" && task === "build" && nativeWeb(pkg)) {
    rmSync(pkg.dir + "/dist", { recursive: true, force: true });
    if (incremental) await emitWeb(options, label);
    const groups = jobs >= 3 && (availableParallelism() >= 8 || incremental) ? ["esm", "cjs", "other"] : ["all"];
    if (targets.has(vendorLabel) && (incremental || jobs > groups.length && availableParallelism() >= 4)) {
      // An existing record is only a hint to avoid speculative work. The
      // vendor task still verifies it and runs the original command on miss.
      const vendorKey = keyOf({ body: { label: vendorLabel, shared }, inputs: {}, layers: [key], capabilities: [] });
      if (!cacheable || values.force || !(await cache.get(vendorKey))) {
        stagedVendor = mkdtempSync(join(tmpdir(), "smithers-vendor-"));
        if (jobs > groups.length) groups.push("vendor");
      }
    }
    const statuses = await Promise.all(groups.map(group =>
      Bun.spawn(["bun", "run", "webpack", "--mode", "production", "--config", root + "/scripts/smithers/webpack.cjs",
        "--env", "group=" + group], { ...options, env: {
          ...(options.env ?? process.env), NODE_ENV: "production", ...(group === "vendor" ? { SMITHERS_VENDOR_STAGE: stagedVendor } : {}),
        } }).exited));
    if (statuses.some(status => status !== 0)) throw Error(label + " failed");
    if (stagedVendor && !groups.includes("vendor")) await compileVendor(options);
  } else if (task === vendorTask && (stagedVendor || (incremental && nativeWeb(pkg)))) {
    // A Web cache hit can still have a missing or damaged vendor tree.
    if (!stagedVendor) {
      stagedVendor = mkdtempSync(join(tmpdir(), "smithers-vendor-"));
      await emitWeb(options, label);
      await compileVendor(options);
    }
    // The Web task has already captured its unmodified output. Only this
    // task may publish the vendor files and update the public declarations.
    rmSync(pkg.dir + "/dist/vendor", { recursive: true, force: true });
    cpSync(stagedVendor, pkg.dir + "/dist", { recursive: true });
    if (await Bun.spawn(["bun", "scripts/build-coordinationos-vendor.ts"], options).exited !== 0) throw Error(label + " failed");
  } else {
    let args = ["bun", "run", task];
    if (task === "build" && nativeTsup(pkg)) {
      args = ["packages/sdk-core", "packages/node-sdk", "packages/operations", "packages/mcp"].includes(pkg.dir)
        ? ["bun", root + "/scripts/smithers/declarations.mjs"] : ["bun", "--bun", "run", task];
    }
    if (incremental && pkg.dir === "apps/openkey-example" &&
        task === "build" && !pkg.scripts.prebuild && !pkg.scripts.postbuild && pkg.scripts.build === "GENERATE_SOURCEMAP=false npx react-app-rewired build") {
      args = ["bun", "run", "react-app-rewired", "build", "--config-overrides", root + "/scripts/smithers/native.cjs"];
      options.env = { ...process.env, GENERATE_SOURCEMAP: "false" };
    }
    if (task === "test") args.unshift("bash", root + "/.github/scripts/run-private-tests.sh");
    const child = Bun.spawn(args, options);
    if (await child.exited !== 0) throw Error(label + " failed");
  }
  if (task === vendorTask && !existsSync(pkg.dir + "/dist/vendor")) throw Error(label + " did not produce dist/vendor");
  if (!cacheable) return;
  for (const dir of dirs) if (!existsSync(dir)) throw Error(label + " did not produce " + dir);
  const output = await Promise.all(dirs.map(dir => captureOutDir(root, cacheDirectory, dir)));
  await cache.put(key, { label, key, target: task === "lint" ? "Shell.Test" : "Shell.Build", exitOk: true, output, storedAt: new Date().toISOString() }, { shared: false });
  return output;
}

try {
  await schedule(schedulePlan, command === "dev" ? Math.max(1, targets.size) : jobs, async label => {
    const start = performance.now();
    await execute(label);
    if (ci) console.log("[profile] " + label + " " + Math.round(performance.now() - start) + "ms");
  });
  console.log("[smithers] " + ran + " ran, " + hits + " cached (" + restored + " restored)");
} finally {
  if (stagedVendor) rmSync(stagedVendor, { recursive: true, force: true });
  await cache.close();
}

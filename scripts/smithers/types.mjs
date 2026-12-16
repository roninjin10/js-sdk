// These builds leave every workspace import external. Recheck the proof if
// a bundler config changes. The default is the full transitive graph.
const external = new Map([
  ["packages/server", "d32c86fb03527a825b3ec05211c9ae28b32418f3c914e8bb519f1377dedacadc"],
  ["packages/vfs", "ed71de9a2288998b9c179eff3fa7a5519e8176be01d5094374200fe938cb6fec"],
  ["packages/mcp", "785a93b93f85fe7e8a71dc9ac963623a7233a04491e041fc45bf35e5a3f93a92"],
  ["packages/sdk-core", "fc3f65497b8a5fe89b3ad386da05b33a8e4caa7408f9aa5064b23fcddc22d3c7"],
  ["packages/node-sdk", "eee63db081603f713992d6b795b77a83ac946fab8ed61f9b1d10064437949e06"],
]);

export function externalBuild(pkg, inputs) {
  const { dir, scripts } = pkg;
  if (scripts.prebuild || scripts.postbuild) return false;
  const tsc = dir === "packages/courier" && scripts.build === "tsc -p tsconfig.json";
  if (!tsc && (scripts.build !== "tsup" || !external.has(dir) ||
    inputs[dir + "/tsup.config.ts"] !== external.get(dir))) return false;
  return true;
}

export function declarationView(pkg, output, source) {
  if (output.length !== 1 || output[0].outDir !== pkg.dir + "/dist") return;
  const entries = output[0].entries;
  if (entries.some(e => e.kind !== "file") || !entries.some(e => /\.d\.[cm]?ts$/.test(e.path))) return;
  // A file appearing/disappearing can change resolution even if it is JS.
  return { manifest: source[pkg.dir + "/package.json"],
    entries: entries.map(e => /\.[cm]?js(\.map)?$/.test(e.path) ? e.path : e) };
}

const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const local = createRequire(resolve("package.json"));
const configs = local("./webpack.config.cjs");
const tsLoader = local.resolve("ts-loader");
if (configs.filter(cfg => cfg.output.filename === "index.cjs").length !== 1 ||
    configs.some(cfg => cfg.module.rules[0].use !== "ts-loader" || cfg.output.path !== resolve("dist"))) {
  throw Error("Review the Web SDK declaration owner and shared TypeScript rules before splitting this build");
}
let shared;
const plugin = {
  apply(compiler) {
    const { Compilation, NormalModule } = compiler.webpack;
    shared ??= compiler;
    compiler.hooks.thisCompilation.tap("SdkTypes", compilation => {
      // Share a type-checked program across the secondary bundles. ts-loader
      // indexes its programs by compiler. Do not touch other loaders.
      NormalModule.getCompilationHooks(compilation).loader.tap("SdkTypes", (context, mod) => {
        if (mod.loaders.length === 1 && mod.loaders[0].loader === tsLoader) context._compiler = shared;
      });
      compilation.hooks.processAssets.tap({
        name: "SdkTypes", stage: Compilation.PROCESS_ASSETS_STAGE_REPORT,
      }, () => {
        for (const asset of compilation.getAssets()) {
          if (/\.d\.ts(\.map)?$/.test(asset.name)) compilation.deleteAsset(asset.name);
        }
      });
    });
  },
};

// The CJS entry owns the public declarations. Leave its ts-loader program
// independent so the order in which sibling entry points load cannot affect
// the ordering of types in a declaration.
module.exports = ({ group }) => {
  const result = configs.map(cfg => cfg.output.filename === "index.cjs" ? cfg
    : { ...cfg, plugins: [...cfg.plugins, plugin] });
  if (group === "all") return result;
  return result.filter(({ output: { filename } }) => group === (
    filename === "index.cjs" ? "cjs" : filename === "index.mjs" ? "esm" : "other"
  ));
};

const { createRequire } = require("node:module");
const { isAbsolute, relative, resolve } = require("node:path");
let tsLoader, shared;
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

function stageVendor(local, stage) {
  const distDir = resolve("dist"), vendorDir = resolve("dist/vendor");
  const vendor = local("./webpack.coordinationos-vendor.config.cjs");
  if (!stage || !vendor || typeof vendor !== "object" || Array.isArray(vendor) ||
      vendor.output?.path !== vendorDir || vendor.output.clean ||
      (vendor.plugins ?? []).some(p => p?.constructor?.name === "CleanWebpackPlugin")) {
    throw Error("Review the CoordinationOS vendor Webpack config before staging this build");
  }
  const stagedVendorDir = resolve(stage, "vendor");
  const stagePlugin = {
    apply(compiler) {
      compiler.hooks.emit.tap("StageVendor", compilation => {
        for (const { name } of compilation.getAssets()) {
          const rel = relative(distDir, resolve(vendorDir, name.split("?")[0]));
          if (!rel || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel)) {
            throw Error("Unexpected vendor asset outside dist: " + name);
          }
        }
        compiler.outputPath = stagedVendorDir;
      });
      compiler.hooks.afterEmit.tap("StageVendor", () => { compiler.outputPath = vendorDir; });
    },
  };
  return { ...vendor, plugins: [...(vendor.plugins ?? []), stagePlugin] };
}

// The CJS entry owns the public declarations. Leave its ts-loader program
// independent so the order in which sibling entry points load cannot affect
// the ordering of types in a declaration.
module.exports = ({ group, stage = process.env.SMITHERS_VENDOR_STAGE } = {}) => {
  const local = createRequire(resolve("package.json"));
  const optimize = process.env.SMITHERS_CI_MINIFY === "1" ? require("./native.cjs").web : x => x;
  if (group === "vendor") return optimize(stageVendor(local, stage), "vendor");
  const configs = local("./webpack.config.cjs");
  tsLoader = local.resolve("ts-loader");
  shared = undefined;
  if (configs.filter(cfg => cfg.output.filename === "index.cjs").length !== 1 ||
      configs.some(cfg => cfg.module.rules[0].use !== "ts-loader" || cfg.output.path !== resolve("dist"))) {
    throw Error("Review the Web SDK declaration owner and shared TypeScript rules before splitting this build");
  }
  const result = process.env.SMITHERS_CI_MINIFY === "1" ? configs.map(optimize) : configs.map(cfg => cfg.output.filename === "index.cjs" ? cfg
    : { ...cfg, plugins: [...cfg.plugins, plugin] });
  if (group === "all") return result;
  return result.filter(({ output: { filename } }) => group === (
    filename === "index.cjs" ? "cjs" : filename === "index.mjs" ? "esm" : "other"
  ));
};

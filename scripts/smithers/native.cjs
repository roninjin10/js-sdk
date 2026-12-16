const { resolve } = require("node:path");
const Terser = require(require.resolve("terser-webpack-plugin", { paths: [process.cwd()] }));

function minify() {
  return new Terser({ minify: Terser.esbuildMinify, parallel: false,
    terserOptions: { target: "es2020", legalComments: "inline" } });
}

module.exports = (config, env) => {
  const cra = require(resolve("config-overrides.js"))(config, env);
  if (cra.optimization.minimizer[0].constructor.name !== "TerserPlugin") throw Error("Unexpected app minimizer");
  cra.optimization.minimizer[0] = minify();
  return cra;
};

module.exports.web = (config, index) => {
  const [ts, ...rest] = config.module.rules;
  if (ts.use !== "ts-loader") throw Error("Review Web SDK TypeScript rule");
  return {
    ...config,
    module: { ...config.module, rules: [{ ...ts, use: require.resolve("./precompiled.cjs") }, ...rest] },
    cache: {
      type: "filesystem", name: "web-" + index, cacheDirectory: resolve("../../.smithers-cache/webpack"),
      version: process.env.SMITHERS_WEB_VERSION,
      buildDependencies: { config: [__filename, resolve("webpack.config.cjs"), resolve("webpack.coordinationos-vendor.config.cjs")] },
    },
    snapshot: { module: { hash: true, timestamp: false } },
    optimization: { ...config.optimization, minimizer: [minify()] },
  };
};

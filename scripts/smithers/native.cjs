const {resolve}=require("node:path");
const Terser=require(require.resolve("terser-webpack-plugin",{paths:[process.cwd()]}));
function minify(){return new Terser({minify:Terser.esbuildMinify,parallel:false,terserOptions:{target:"es2020",legalComments:"inline"}});}
module.exports = (config,env) => {
  const cra = require(resolve("config-overrides.js"))(config,env);
  if (cra.optimization.minimizer[0].constructor.name !== "TerserPlugin") throw Error("Unexpected app minimizer");
  cra.optimization.minimizer[0]=minify();
  return cra;
}
module.exports.web = config => ({
  ...config, optimization: { ...config.optimization, minimizer: [minify()] },
});

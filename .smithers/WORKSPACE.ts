import { Smithers as S } from "@smthrs/targets";

const runtime = S.Runtime.Bun({ version: ">=1.4.0" });

export const Workspace = S.Workspace("tinycloud-web-sdk", {
  repository: "git+https://github.com/TinyCloudLabs/js-sdk.git",
  cache: S.Cache({ directory: ".flows" }),
  runtime,
  packageManager: S.PackageManager.BunPackages({ runtime }),
  nodeModules: S.Npm.NodeModules({ packageJson: S.file("//package.json") }),
  host: S.Host({ bins: ["git", "bun", "node", "bash"] }),
  sandboxes: S.Sandboxes({ default: S.Sandbox.None() }),
});

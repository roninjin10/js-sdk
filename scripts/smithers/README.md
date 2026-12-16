# Workspace runner

The root commands in [package.json](../../package.json) use [Smithers](https://github.com/smithersai/smithers)
through its published planner, scheduler and artifact cache. The adapter in
[smithers.mjs](../smithers.mjs) runs Bun scripts in the checkout. A build can
read its environment and the network. It has the same access as the user running it.

## What runs after an edit

1. The workspace job checks the syntax of changed JS and TypeScript before installing packages.
   Locally, `bun run check` checks tracked and untracked edits before opening the build cache.
2. [graph.mjs](graph.mjs) reads Bun workspaces and follows internal dependencies,
   including the extra Node SDK type dependency for Courier Channels. The default
   build limit is ten concurrent tasks. Use `--jobs=4` on a smaller machine.
3. A cache key includes source bytes, lockfile, manifests, platform, tool versions,
   relevant compiler environment variables and dependency keys. Bun copies each
   workspace's version into the lockfile. When it matches the local manifest and
   workspace link, only that package and its consumers need the version in their
   keys. A third-party resolution change still invalidates the whole graph.
   For tsup packages
   with explicit entries, [tsup.mjs](tsup.mjs) recognizes isolated Bun tests.
   Production references to tests or fixtures and computed imports keep the wider
   input set. The Web SDK build excludes its separate tests and e2e directories.
   Keep inputs current when changing a bundler or adding a code generator.
4. The Web SDK job adds `--with-vendor` to the build. Smithers verifies the
   CoordinationOS bundle and manifest under `dist/vendor` after restoring the
   parent Web SDK build. A local run requests that bundle only when a selected
   test needs it.
5. Smithers compares output trees against their manifests and verifies stored blobs
   before restoring a changed tree. The Rust build owns both WASM targets. The Node
   wrapper owns generated bindings and dist. Most packages own dist. Declare other
   output directories in `outputDirs` before adding a new build. The Workspace job
   saves the cache on master. A PR can read it. Deleting `.smithers-cache/` is safe.
6. ESLint uses its content cache. Two review checks always run during an unfiltered
   check. The first rejects [runtime dependencies at the root](https://github.com/TinyCloudLabs/js-sdk/pull/42#discussion_r2727539856).
   The second parses [standalone browser and worker imports](https://github.com/TinyCloudLabs/js-sdk/pull/511#discussion_r4262611468)
   as soon as Replica is ready. The bundled KV client is outside that standalone contract.

## Test selection

`bun run affected` selects Web SDK unit tests only. A test-only edit selects the
changed test files. For Web SDK source edits the TypeScript preprocessor follows
imports, type imports, re-exports, literal dynamic imports and require calls.
Readers with computed imports or file reads are included conservatively. Changes
outside the recognized Web SDK source and test trees, deleted files and declaration
edits select the full suite. This is a local feedback command. Dynamic runtime
behavior can escape static analysis, so CI retains every test file.

`bun run test:web` assigns the largest files to the lightest shard first. Within
a shard, previous failures go first. The [Smithers classifier](vendor/README.md)
can use up to half the first batch for likely failures. It looks at changed
paths and test names. The rest run longest first. Use `--order=baseline`
to disable predictions or [replay both orders](benchmark/README.md).
CI compares the checked-out merge with its first parent. Locally, the
default input is the working tree against HEAD, including untracked files.
Workers pull another file when they finish. Timing records only affect order.
`--prebuilt` is for CI after both the Web SDK and CoordinationOS vendor builds.
Tests, docs and development servers never replay a cached success.

Run the runner's own tests with
`bash .github/scripts/run-private-tests.sh bun test scripts/smithers/`.

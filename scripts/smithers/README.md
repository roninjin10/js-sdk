# Workspace runner

The root commands in [package.json](../../package.json) use [Smithers](https://github.com/smithersai/smithers)
through its published planner, scheduler and artifact cache. The adapter in
[smithers.mjs](../smithers.mjs) runs Bun scripts in the checkout. A build can
read its environment and the network. It has the same access as the user running it.

## Full checks on one worker

After `bun install --frozen-lockfile`, run `bun run ci:smithers --base=HEAD^`
on a merge checkout with the Workspace job's Node, Rust and wasm-pack setup.
For local edits omit `--base`. Use `--dry-run` to inspect prerequisites.
Smithers schedules the workspace build, lint, Node compatibility checks, CLI
smoke test, reference clients, package exports, vendor build and Web SDK unit
suite together. Browser tests and the runner's own tests are separate.

Each Web test file has its own temporary home, globals and module registry.
Bun 1.4.1 and later run larger queues with `--parallel` and `--isolate`.
Small queues and older runtimes use one process per file.
Workers share Bun's transpiler cache so a dependency compiled by the first
file can be loaded by the next. The cache is deleted when the queue drains.
The queue uses up to 12 workers, limited by available CPUs. The base revision
guides ordering only. Every file still runs on a fully cached build.
The `[profile]` lines show elapsed time per task. Tasks overlap, so adding
these times overstates the total.

On machines with at least eight CPUs, the Web SDK build runs the ESM root,
CJS root and secondary bundles in separate processes. Use `--jobs=2` to
keep them in one process. The Webpack adapter shares a type-checked
`ts-loader` program across secondary bundles. The CJS root keeps its own
program and writes the declarations for the main build. Recheck the loader
context and compare emitted files on Webpack or `ts-loader` upgrades.

## Repeating checks on a trusted worker

Run `bun run ci:smithers --incremental` after installing the frozen lockfile.
Keep the checkout and its private `.smithers-cache` between runs. A clean
worker runs every check. Never share this cache across trust boundaries.

* The CLI smoke test and reference client checks reuse successful results
  when their commands, runtime, inputs and dependency keys match.
* The Node API scan reuses clean files by content, effective Node floor,
  checker and TypeScript version. It discovers the packages and files again.
* Web tests can reuse successful files from a passing suite when the build,
  workspace trees, fixtures, runner and environment match. The log lists
  each reuse. Files with skips and integration tests run again. Changes to
  shared inputs invalidate the whole suite. Time, network and external
  state are outside this model. Keep those tests out of the offline cache.

This mode runs tsup under Bun, emits Web TypeScript once and uses esbuild
to minify the Web and OpenKey bundles. JavaScript bytes and declaration
ordering can differ. Use `bun run build:release` to make release artifacts.
To check a suspected stale result, omit `--incremental` for fresh checks,
or add `--force` to rebuild all targets too.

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
   Core, Replica, Node, Web and OpenKey can reuse builds across edits confined
   to the Services feed or migration entry. Services still rebuilds and
   checks all types. Changes to any declaration, shared file or other entry
   propagate. A direct reference or an unknown computed import in production
   code disables this optimization. The CLI always receives the full key.
   Review the consumer list in [graph.mjs](graph.mjs) if a plugin, generator
   or alias starts reading these entries.
4. The Web SDK job adds `--with-vendor` to the build. On a miss, a spare
   worker can build CoordinationOS into a temporary directory alongside the
   main bundle. Smithers captures the main build before publishing the staged
   files. The vendor compiler updates declarations outside `dist/vendor`,
   so its cache record covers the complete final `dist` tree. Consumers
   wait for publication. A local affected run requests that bundle only
   when a selected test needs it.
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

Run `bun run affected` after an edit. The command checks the workspace build
and lint cache, then runs the selected Web SDK files. Use
`bun run affected --base=origin/master --dry-run --explain` to inspect
selection for the whole branch, including uncommitted edits.

The [Bun adapter](impact-graph.mjs) uses the project's TypeScript compiler.
It follows aliases, re-exports, type imports, tests importing other tests,
fixture paths and workspace builds. It caches syntax by file content and
compiler and parser versions. Each invocation resolves imports again so a
new file or a changed alias can redirect an existing import.

An unresolved import or a computed read keeps its readers in the queue.
A shared preload change, lockfile edit or analysis failure selects the full
suite. A one-test edit can therefore run more files than before. Static
analysis can miss runtime behavior. CI runs the full suite whenever the Web SDK
job applies. The classifier only changes the order.

`bun run test:web` assigns the largest files to the lightest shard first. Within
a shard, previous failures go first. The [Smithers classifier](vendor/README.md)
can use up to half the first batch for likely failures. It looks at changed
paths and test names. The rest run longest first. Use `--order=baseline`
to disable predictions or [replay both orders](benchmark/README.md).
CI compares the checked-out merge with its first parent. Locally, the
default input is the working tree against HEAD, including untracked files.
Workers pull another file when they finish. Timing records only affect order.
`--prebuilt` is for CI after both the Web SDK and CoordinationOS vendor builds.
Package test scripts, docs and development servers always run.

Run the runner's own tests with
`bash .github/scripts/run-private-tests.sh bun test scripts/smithers/`.

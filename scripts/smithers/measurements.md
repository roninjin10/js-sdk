# Local measurements

These are command wall times on one M3 Max MacBook Pro with Bun 1.4.1,
Node 20.19.4, Rust 1.100.0 and wasm-pack 0.13.1. Both checkouts used
`dc0ef24c5d85d5bb711ac264ff5e1df8f77e39cc`, with the migration applied to
one. Dependencies were installed and Cargo was warm. There was no remote
cache, runner provisioning, queue or network test in these timings.

## Build and lint

Turbo 2.11.9 ran `bun run build && bun run lint`. Smithers ran `bun run check`,
including the two new review rules. Both graphs had the same 30 workspaces
and build dependencies, 20 build scripts and one package lint script.

| Input patch reversed at the same checkout | Turbo | Initial Smithers | Final Smithers |
| --- | ---: | ---: | ---: |
| CLI feed withdrawal, 9b9f71026 | 9.8474 s | 5.1749 s | 5.1215 s |
| MCP signature test, 96e8cd5f | 3.8935 s | 3.8835 s | 0.5177 s |
| SDK Core test fixture, 785fecccd | 99.6719 s | 85.1749 s | 0.5262 s |
| Arithmetic mean | 37.8043 s | 31.4111 s | 2.0551 s |

The ratio of means was **18.4×**. The fixture accounts for most of that
difference. These are three selected input changes, one measurement per
change. They do not estimate average pull request CI. The MCP and SDK Core
rows measure the cost of checking the production build after test edits.
Neither command in this table runs that package's tests.

To reproduce, use disposable checkouts with the same environment on both sides.

```sh
export BUILD_SETUP_ENABLED=true NODE_OPTIONS=--max-old-space-size=6144
export TURBO_CACHE=local:rw TURBO_TELEMETRY_DISABLED=1
bun install --frozen-lockfile
# Run the arm's command above once to warm its cache.
# For each SHA in the table, use a fresh patch outside the working tree.
git diff -R "$sha^" "$sha" -- packages/cli/src packages/mcp/src packages/sdk-core/test-fixtures > "$patch"
git apply "$patch"
# Time the arm's command from launch until exit.
git apply -R "$patch"
# Run the command again to restore the original state before the next edit.
```

Across seven unchanged runs the medians were 614 ms for Turbo and 519 ms for
Smithers. The first run with new Smithers keys took 98.36 s. An edit to a
production file can still require webpack and the app build. Outputs from
separate checkouts were not byte-identical. Differences included declaration
ordering and chunk names in SDK Core and hashed assets in the OpenKey app.
The test and export checks below cover behavior, not byte reproducibility.

## Web SDK unit tests

With bundles already built, the original per-file shell loop took 68.14 s.
The new runner matched each file's pass, skip and failure counts across all
153 files. There were 2,043 passing tests, four skipped tests and no failures.
The skips were in the optional OpenCredentials integration file.

| Processes on the Pro | Seconds |
| ---: | ---: |
| 4 (the workflow setting) | 19.316 |
| 8 | 11.250 |
| 12 | 9.076 |
| 20 | 8.530 |

For a distributed run, the Air and Pro used matching dependencies, Bun and
prebuilt outputs. The Air ran `bun run test:web --prebuilt --jobs=8 --shard=1/2`
and the Pro ran `bun run test:web --prebuilt --jobs=14 --shard=2/2`.
Wall times from launching both commands through the last exit, including SSH,
were 7.795, 6.542 and 6.548 s. The median was 10.4× faster than the serial
loop. The comparison uses more hardware and excludes artifact transfer.
It does not include Playwright or the separate vendor build.

With five shards (three on the Air and two on the Pro) the times were
8.647, 6.980 and 6.970 s. The extra processes did not help. Both arrangements
matched the serial per-file inventory with zero duplicates or omissions.

## Time to the first syntax diagnostic

In disposable workspaces, append `export const syntaxFailure = ;` to
`packages/<package>/src/index.ts` one package at a time, run the same command
as the build comparison, then restore the file. Time from launch to the
first compiler error or the preflight message naming the broken file.
Both arms failed every probe. These are injected syntax errors, not type
errors, runtime errors or historical CI failures.

| Package | Turbo | Smithers |
| --- | ---: | ---: |
| VFS | 365 ms | 71 ms |
| CLI | 406 ms | 61 ms |
| SDK Core | 382 ms | 71 ms |
| MCP | 413 ms | 61 ms |
| Web SDK | 38,984 ms | 69 ms |

The median fell from 406 to 69 ms (5.9×). Webpack made the mean much larger
at 8.11 s versus 66 ms. The first Web SDK attempt failed after 75.1 s,
but the timer missed webpack's `ERROR in` format and Turbo had additional
cache misses. The table uses a paired rerun after warming the cache and
correcting the diagnostic matcher. Each other package had a single paired run
in this sweep. In a separate three-pair VFS probe the median times were
381 and 54 ms.

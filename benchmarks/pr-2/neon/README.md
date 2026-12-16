# Full checks across 100 SDK pull requests

[PR #2](https://github.com/roninjin10/js-sdk/pull/2) · [Per-PR timings](timings.csv) · [Summary](summary.json) · [Final runner](https://github.com/roninjin10/js-sdk/commit/0ea0ce3747c09b63f84bfb0b0065359933b982ee)

## What was timed

Each row in [sample.json](sample.json) identifies one numbered merge and its exact first parent. These are the 100 consecutive PRs from the [original comparison](https://github.com/roninjin10/js-sdk/tree/e879ec971674af04f119f650f1afb6623148e427/benchmarks/pr-2/timing) ending at dc0ef24c5. The upstream Workspace and Web SDK workflow definitions stayed fixed over that range.

I installed the runner separately and overlaid it onto each historical checkout. The original root manifest and frozen lockfile determine SDK dependencies. The Web ESLint command uses the PR’s content cache. Each parent gets an untimed install, build, lint and CoordinationOS vendor build. The merge starts with no test timing history.

The clock starts just before the merge’s syntax preflight. It covers frozen install, workspace build and lint, Node API compatibility, the Node 20 CLI smoke test, reference client typecheck and tests, package exports, the vendor build, every Web SDK unit test file and collection of file outcomes. A build hit still verifies the output tree. Every Web test file runs in a separate Bun process with its own temporary home. No test result is reused. The clock excludes queueing, provisioning, checkout, parent warmup, installing the runner itself, its own regression tests, browser tests and unrelated workflows.

## Runs

| Series | Runner | Evidence |
| --- | --- | --- |
| Turbo and previous Smithers | Same Ubuntu machine for each pair, order alternated. Serial Web tests on Turbo and four workers on Smithers. | [Saved measurements](previous.json) · [Original run](https://github.com/roninjin10/js-sdk/actions/runs/49793546418) |
| Parallel checks | Overlap independent checks, use narrower Services dependencies and share type checking across secondary Web bundles. | [Scheduler rows](scheduler.json) · [Workflow](https://github.com/roninjin10/js-sdk/actions/runs/49820503813) · [Source](https://github.com/roninjin10/js-sdk/tree/f6d380da095c0bf09865d200cc07f2568ea2f89d) |
| Final Smithers | Also share Bun’s transpiler cache within a single test queue and stage the vendor bundle concurrently. | [GitHub rows](github.json) · [Workflow](https://github.com/roninjin10/js-sdk/actions/runs/49823731437) · [Source](https://github.com/roninjin10/js-sdk/tree/62f31001b68e526fa06396136ee0d69a574ef95e/benchmarks/history) |
| Local runs of final Smithers | One continuous checkout and build cache on each of two machines, each starting with a fresh Smithers cache. | [M3 Max MacBook Pro](mac.json) · [M5 MacBook Air](m5.json) |

Each GitHub run used 20 Ubuntu 24.04 jobs with five PRs per job. New runs used the same SHAs and workload, on different machines from the saved baselines. Runner variance and cache conditions can change timings. I did not rerun Turbo. Node 20.19.4 and Bun 1.4.1 were pinned. A local run has more CPU parallelism and keeps the cache through all 100 PRs. Its timing describes local feedback. The differences between GitHub and Mac times cannot be attributed to code changes alone.

The M3 Max also ran a [six-PR control](control.json) on the previous Smithers version and a [30-PR preliminary run](pilot.json) on the intermediate build. I stopped that pilot after the first 30 rows so the final build could use the machine. Neither sample contributes to a 100-PR average.

## Correctness and counting

Run `python3 report.py` here to validate all rows and regenerate [the chart](timings.svg), CSV and summary from the raw records. Every PR contributes once to each mean. P95 uses nearest rank. Durations in the raw data and CSV are milliseconds. The summary uses seconds. Per-task profiles include concurrent work and cannot be summed to get wall time.

The script compares SHA pairs, file counts, skipped paths and a SHA-256 digest of sorted Web test file paths and statuses. The saved baseline contains file outcomes only. The new runs also record per-suite Bun case counts. One credentials integration file is skipped per PR without its optional fixture. These checks cannot establish binary equivalence across all 100 PRs.

For [#1333](https://github.com/TinyCloudLabs/js-sdk/pull/1333) I separately compared [stock](stock-air.json) and [staged](opt-air.json) Webpack output on the M5. All 340 files before vendor publication and all 343 afterward had matching paths and hashes. Repeating the builds through Smithers with the output tree deleted and then a damaged vendor file also reproduced those inventories. These are output tests for a single change.

[Four Services comparisons](entries.json) explain a cache hit and three misses. The feed implementation in #1350 changed only its JS bundles and maps. Feed declarations changed in #1267 and #1306. Migration and root declarations changed in #1337. The adapter keeps every declaration in the downstream key. To repeat this check, run `python3 entries.py /path/to/js-sdk` with a full checkout, Node and Bun. It uses a scratch clone and writes `recomputed.json`.

[trial.py](trial.py) is the timed driver from the benchmark workflow. Use a fresh disposable runner for a replay. The driver replaces the contents of its temporary checkout on every step. Argument `-1` runs the complete sequence used locally. Arguments `0` through `19` select the GitHub batches.

## Local run notes

| Final runner, 100 merges | Mean | Median | p95 | Under 30s |
| --- | ---: | ---: | ---: | ---: |
| M5 MacBook Air | 29.76s | 14.93s | 70.86s | 66 |
| M3 Max MacBook Pro | 30.97s | 13.16s | 74.51s | 67 |

On the M5 the 67 Web build hits averaged 12.94s and the 33 rebuilds averaged 63.93s. This is one pass on each machine. The 0.24s margin on the M5 is too small to assume a repeat will stay below 30s.

The M3 Max also rebuilt Web on 33 PRs. On #1350 the [two Services manifests](m3-1350.json) show both root declarations changed in addition to the four feed files. A diff showed reordered properties. [The sorted lines matched](declarations.json) while the file digests differed. The cache kept the miss. The comparison of sorted lines is diagnostic only. Reordering TypeScript declarations can change their meaning.

The M5 used the same Node, Bun and Rust versions in a separate temporary directory. Another compilation was using CPU and memory during part of the run, including #1311, #1224 and #1312. All timings were kept. Neither local machine was dedicated to the benchmark. The M5's [Services manifests for #1350](m5-1350.json) matched the M3 Max's, including the extra declaration change. The two local samples show the full gate on these workstations, with the same file inventory as the hosted sample.

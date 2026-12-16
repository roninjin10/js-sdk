# Warm SDK checks across 100 pull requests

[PR #2](https://github.com/roninjin10/js-sdk/pull/2) · [Per-merge timings](timings.csv) · [Summary](summary.json) · [SDK runner](https://github.com/roninjin10/js-sdk/commit/1bd5e6ebb10d869109b96e84e0d20d3e460ed065)

## How to read the result

The comparison measures the time to check a change on a prepared GitHub Actions worker. The clock starts before the frozen install for Turbo and before the additional syntax preflight for Smithers and stops when the last required SDK check finishes and Web file results have been collected. It includes the frozen install, workspace builds and lint, Node API compatibility, Node 20 CLI smoke tests, reference client typecheck and tests, vendor build, package exports and Web SDK unit suite.

Each row uses one of the same 100 consecutive [merge and first-parent pairs](sample.json) through dc0ef24c5. The two upstream workflow definitions stayed fixed over that range. Both runs used 20 GitHub-hosted Ubuntu 24.04 jobs with five merges per job, Node 20.19.4 and Bun 1.4.1. They ran at different times on different CPUs. The result combines the runner, hardware, build settings, test parallelism and caching.

| Variant | First-parent warmup | GitHub workflow |
| --- | --- | --- |
| [Turbo](turbo.json) on x64 | Install, build, lint and vendor build. Web tests run serially on the merge. | [49793546418](https://github.com/roninjin10/js-sdk/actions/runs/49793546418) |
| [Smithers](smithers.json) on Arm64 | Frozen install and incremental CI on the parent. Up to four isolated Web test workers on the merge. | [49875561034](https://github.com/roninjin10/js-sdk/actions/runs/49875561034) |

I overlaid the [benchmark runner](https://github.com/roninjin10/js-sdk/blob/8e83f489ca41cf503c63a9e89fcba0b5b39a0ace/benchmarks/history/trial.py) onto each checkout. It uses historical SDK manifests and lockfiles, a separate installation of Smithers, content-based Web ESLint caching, and the PR’s Node compatibility and CLI scripts. The command is `bun scripts/smithers.mjs ci --incremental --base=HEAD^`. It checks cached build outputs against their manifests. The CI compiler can change minified JavaScript and declaration layout. This comparison measures test outcomes and does not establish release artifact equivalence.

Queueing, checkout, runner and toolchain setup, parent warmup, separate audits, runner regression tests and Playwright are outside the timer. The numbers describe the warm command inside each job. The complete workflow takes longer.

## Independent checks

The timed runs executed 5,503 Web files and reused 9,527 successful files. On the 64 merges with reuse, the driver then ran the full Web unit queue again and required identical file paths, statuses and case totals. It also rechecked all 50 CLI and 67 reference-client cache hits. Audit times are in the CSV. The optional credentials file was skipped on each merge. The baseline records file outcomes only.

Run `python3 report.py` here to validate the paired SHAs, SHA-256 digests of sorted Web file paths and statuses, skips, audit records and required phases, and regenerate the [chart](timings.svg), CSV and summary. Each merge counts once. The summary reports seconds and nearest-rank p95. Raw records and CSV timings use milliseconds. Concurrent task durations overlap.

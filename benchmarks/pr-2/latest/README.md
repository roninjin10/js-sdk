# Full checks across 100 SDK pull requests

[PR #2](https://github.com/roninjin10/js-sdk/pull/2) · [Per-PR timings](timings.csv) · [Summary](summary.json) · [Smithers runner](https://github.com/roninjin10/js-sdk/commit/0ea0ce3747c09b63f84bfb0b0065359933b982ee)

## What was timed

Each row in [sample.json](sample.json) identifies one numbered merge and its exact first parent. These are the 100 consecutive PRs from the history ending at dc0ef24c5. The upstream Workspace and Web SDK workflow definitions stayed fixed over that range.

I installed the runner separately and overlaid it onto each historical checkout. The original root manifest and frozen lockfile determine SDK dependencies. The Web ESLint command uses the PR’s content cache. Each parent gets an untimed install, build, lint and CoordinationOS vendor build. The merge starts with no test timing history.

The clock starts just before the merge’s syntax preflight. It covers frozen install, workspace build and lint, Node API compatibility, the Node 20 CLI smoke test, reference client typecheck and tests, package exports, the vendor build, every Web SDK unit test file and collection of file outcomes. A build hit still verifies the output tree. Every Web test file runs in a separate Bun process with its own temporary home. No test result is reused. The clock excludes queueing, provisioning, checkout, parent warmup, installing the runner itself, its own regression tests, browser tests and unrelated workflows.

## GitHub Actions runs

| Runner | Raw timings | Workflow |
| --- | --- | --- |
| Turbo with serial Web tests | [Turbo](turbo.json) | [49793546418](https://github.com/roninjin10/js-sdk/actions/runs/49793546418) |
| Smithers with four Web workers | [Smithers](smithers.json) | [49823731437](https://github.com/roninjin10/js-sdk/actions/runs/49823731437) · [Runner and benchmark code](https://github.com/roninjin10/js-sdk/tree/62f31001b68e526fa06396136ee0d69a574ef95e/benchmarks/history) |

Both runs used 20 GitHub-hosted Ubuntu 24.04 jobs with five merges per job, Node 20.19.4 and Bun 1.4.1. The saved Turbo measurements came from a separate run. Machine speeds can vary. This comparison includes the change from serial to parallel test execution.

## Correctness and counting

Run `python3 report.py` here to validate all rows and regenerate [the chart](timings.svg), CSV and summary from the raw records. Every PR contributes once to each mean. P95 uses nearest rank. Durations in the raw data and CSV are milliseconds. The summary uses seconds. Per-task profiles include concurrent work and cannot be summed to get wall time.

The script compares SHA pairs, file counts, skipped paths and a SHA-256 digest of sorted Web test file paths and statuses. The saved baseline contains file outcomes only. Smithers also records per-suite Bun case counts. One credentials integration file is skipped per PR without its optional fixture. These checks cannot establish binary equivalence across all 100 PRs.

Each run uses the same ordered [sample](sample.json). The [Smithers driver](https://github.com/roninjin10/js-sdk/blob/62f31001b68e526fa06396136ee0d69a574ef95e/benchmarks/history/trial.py) runs batches 0–19 in separate workspaces.

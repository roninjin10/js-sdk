# Warm SDK checks across 100 pull requests

[PR #2](https://github.com/roninjin10/js-sdk/pull/2) · [Per-merge timings](timings.csv) · [Summary](summary.json) · [SDK runner](https://github.com/roninjin10/js-sdk/commit/5e09f1352e1d1a927648da505b5366c969040422)

## How to read the result

The comparison measures the time to check a change on a prepared GitHub Actions worker. The clock starts before the frozen install for Turbo and before the additional syntax preflight for Smithers and stops when the last required SDK check finishes and Web file results have been collected. It includes the frozen install, workspace builds and lint, Node API compatibility, Node 20 CLI smoke tests, reference client typecheck and tests, vendor build, package exports and Web SDK unit suite.

Each row uses one of the same 100 consecutive [merge and first-parent pairs](sample.json) through dc0ef24c5. The two upstream workflow definitions stayed fixed over that range. Both runs used 20 GitHub-hosted Ubuntu 24.04 jobs with five merges per job, Node 20.19.4 and Bun 1.4.1. They ran at different times on different CPUs. The result combines the runner, hardware, build settings, test parallelism and caching.

| Variant | First-parent warmup | GitHub workflow |
| --- | --- | --- |
| [Turbo](turbo.json) on x64 | Install, build, lint and vendor build. Web tests run serially on the merge. | [49793546418](https://github.com/roninjin10/js-sdk/actions/runs/49793546418) |
| [Smithers](smithers.json) on Arm64 | Frozen install and incremental CI on the parent. Up to four isolated Web test workers on the merge. | [49896905079](https://github.com/roninjin10/js-sdk/actions/runs/49896905079) |

Each [job](https://github.com/roninjin10/js-sdk/blob/7af219aa8d78a90d49df2243810965e6c626b794/.github/workflows/history.yml) clones [the fresh fork](https://github.com/smithersai/js-sdk/tree/76c922baccf8e84aa818fc77b80ad42e7e4377c3), runs the homepage setup command and checks the generated config byte for byte. The [driver](https://github.com/roninjin10/js-sdk/blob/7af219aa8d78a90d49df2243810965e6c626b794/benchmarks/history/trial.py) puts only that config into the historical checkout. It verifies clean tracked files before install and uses the [preview CLI](https://github.com/smithersai/smithers/tree/cf8dd2825a38f48b5be8e7e45a0b8b8e986f5c50) from the separate setup checkout. The timed command runs syntax preflight, `bun install --frozen-lockfile` and `smithers-bun ci --incremental --base=HEAD^`. Historical package scripts, Node checks, CLI smoke tests and lockfiles remain intact. The opt-in compiler can change JS minification and declaration layout. The benchmark checks test outcomes. Use ordinary builds for releases.

Queueing, checkout, runner and toolchain setup, parent warmup, separate audits, runner regression tests and Playwright are outside the timer. The numbers describe the warm command inside each job. The complete workflow takes longer.

## Independent checks

The timed runs executed 5,503 Web files and reused 9,527 successful files. On the 64 merges with reuse, the driver then ran the full Web unit queue again and required identical file paths, statuses and case totals. It also rechecked all 49 CLI and 66 reference-client cache hits. Audit times are in the CSV. The optional credentials file was skipped on each merge. The baseline records file outcomes only.

Run `python3 report.py` here to validate the paired SHAs, SHA-256 digests of sorted Web file paths and statuses, skips, audit records and required phases, and regenerate the [chart](timings.svg), CSV and summary. Each merge counts once. The summary reports seconds and nearest-rank p95. Raw records and CSV timings use milliseconds. Concurrent task durations overlap.

## Agent setup on the fresh fork

Three disposable clones used the same [source revision](https://github.com/smithersai/js-sdk/tree/76c922baccf8e84aa818fc77b80ad42e7e4377c3). Two had the [updated skill](https://github.com/smithersai/smithers/blob/cfcaa2184039045e4ec5cb774bd7572328ca8921/packages/smithers/skills/smithers/SKILL.md) available. The third used a plain clone with installed Smithers skills disabled. Each used the [exact prompt](setup.txt) copied from the rendered page. Each ran Luna on macOS with Bun 1.4.1. Timing spans launching the agent through its final reply, excluding cloning, project install and tests. The three transcripts show zero failed commands and no retries. Each trial reported OpenTelemetry peer warnings. No credential or transcript contents are published.

| Trial | Seconds | Setup commands | Extra skill reads | Uncached input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 20 | 1 | 1 | 19,063 | 515 |
| 2 | 17 | 1 | 0 | 10,255 | 426 |
| 3 | 17 | 1 | 0 | 15,124 | 375 |

All four outputs matched byte for byte across trials. They were `smithers.bun.json`, `package.json`, `bun.lock` and `.gitignore`. The CLI selected the bundled TinyCloud example after matching its workflow and script digests. A generic setup is a build and lint draft. Switching over the Turbo commands in PR #2 is a separate migration step.

After the frozen install, one local run of the configured command took 105s cold and 2s with no edits. A forced rerun took 31s with compiler state still warm. File outcomes and case totals matched across the three runs (154 files, 2,044 passes, 4 skipped cases). These measurements are separate from the historical Actions results.

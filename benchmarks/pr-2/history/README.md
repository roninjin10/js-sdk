# 100 paired GitHub Actions runs

[Workflow and public logs](https://github.com/roninjin10/js-sdk/actions/runs/49733161640) · [Benchmark runner](https://github.com/roninjin10/js-sdk/tree/397c6d4fba870e2fc7504888d1bd1532dc2eb486/benchmarks/history) · [PR #2](https://github.com/roninjin10/js-sdk/pull/2)

The sample comprises the most recent 100 first-parent commits ending in a numbered PR reference on TinyCloudLabs/js-sdk through `dc0ef24c5`. Each PR appears once. The upstream Workspace and Web SDK workflow definitions stayed constant over the sample (December 1–15, 2026). Release commits without a PR number can still be the parent of a measured PR.

Twenty Ubuntu 24.04 jobs each ran five PR pairs in chronological order. The two configurations ran sequentially on the same machine in separate local clones, alternating which went first. Each kept its own build cache through the five PRs. Each ran install, build and lint on the exact first parent before timing the merge. Both could use the job’s package download cache. Node 20.19.4 and Bun 1.4.1 were pinned.

Both used the historical SDK manifest and frozen lockfile. The Smithers runner from PR #2 was installed separately. Its Web SDK lint script used the PR’s content cache option. Turbo ran `bun run build` then `bun run lint` with local caching enabled. Smithers ran its combined check, including the review guards. Web SDK files ran serially in the upstream loop or on four Smithers workers, always in isolated processes.

## What the clock includes

Elapsed wall time starts after checkout, just before the syntax preflight on Smithers or locked install on Turbo. It ends after Web SDK unit tests and inventory collection. It includes install, the Node API floor check, build and lint, CLI and reference client checks, export validation and vendor generation. This combines the common checks into one sequence and always runs the Web SDK tests. It excludes queueing, checkout, provisioning, bootstrapping the benchmark runner, parent warmups, the runner’s own tests, browser tests and unrelated jobs. It cannot predict time until every PR check finishes.

A pair is eligible only when both parent warmups and both workloads pass and the sorted test-file paths and file statuses match. Each record includes a SHA-256 digest of that inventory. A matching file inventory alone cannot prove byte-for-byte output identity or equal assertion counts.

## Reproduce the report

Run `python3 report.py` here. [paired.csv](paired.csv) shows each PR, both commit IDs, which tool ran first, the exclusions, and total, build/lint and unit durations in milliseconds. [observations.json](observations.json) contains the original timing records from the workflow artifacts sorted by index and arm. [edits.json](edits.json) records file counts and whether the first-parent diff touched bun.lock. Means give each PR equal weight. Ratios divide the mean Turbo time by the mean Smithers time. The 95th percentile uses nearest rank.

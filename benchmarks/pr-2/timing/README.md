# 100 paired GitHub Actions runs

[Workflow and public logs](https://github.com/roninjin10/js-sdk/actions/runs/49793546418) · [Benchmark runner](https://github.com/roninjin10/js-sdk/tree/4973f6da0a61245093f33c734ff82fe5bd68a685/benchmarks/history) · [PR #2](https://github.com/roninjin10/js-sdk/pull/2)

The sample comprises the most recent 100 first-parent commits ending in a numbered PR reference on TinyCloudLabs/js-sdk through `dc0ef24c5`. Each PR appears once. The upstream Workspace and Web SDK workflow definitions stayed constant over the sample (December 1–15, 2026). Release commits without a PR number can still be the parent of a measured PR.

Twenty Ubuntu 24.04 jobs each ran five PR pairs in chronological order. The two configurations ran sequentially on the same machine in separate local clones, alternating which went first. Each kept its own build cache through the five PRs. Each ran install, build, lint and vendor generation on the exact first parent before timing the merge. Both could use the job’s package download cache. Node 20.19.4 and Bun 1.4.1 were pinned.

Both used the historical SDK manifest and frozen lockfile. The [Smithers runner from PR #2](https://github.com/roninjin10/js-sdk/commit/efb0bf7e46099ab33daff77576f6bbec996542f3) was installed separately. Its Web SDK lint script used the PR’s content cache option. Turbo ran `bun run build` then `bun run lint` with local caching enabled. Smithers ran its combined check, including the review guards. Web SDK files ran serially in the upstream loop or on four Smithers workers, always in isolated processes.

## What the clock includes

Elapsed wall time starts after checkout, just before the syntax preflight on Smithers or locked install on Turbo. It ends after Web SDK unit tests and inventory collection. It includes install, the Node API floor check, build and lint, CLI and reference client checks, export validation and vendor generation. This combines the common checks into one sequence and always runs the Web SDK tests. It excludes queueing, checkout, provisioning, bootstrapping the benchmark runner, parent warmups, the runner’s own tests, browser tests and unrelated jobs. It cannot predict time until every PR check finishes.

A pair is eligible only when both parent warmups and both workloads and the affected run pass and the sorted test-file paths and file statuses match. Each record includes a SHA-256 digest of that inventory. A matching file inventory alone cannot prove byte-for-byte output identity or equal assertion counts.

## Agent feedback

After the full run finished, the Smithers checkout ran the prebuilt Web SDK test command again with `--affected`. The comparison uses four workers for both the full and selected suites. Both start without prior timing history. The affected clock includes Git, TypeScript analysis, scheduling and execution. It excludes install, build and lint. The parent primed the syntax cache. The full suite always ran first, so the second run could benefit from filesystem caches. This is a separate measurement and is excluded from the CI comparison above.

The throwaway runner passes the committed merge diff to the selector. This keeps the harness files and lint option out of the change list. Local use also includes uncommitted and untracked changes. The harness verifies that every selected file completed once with the same status as its full run. The [separate historical replay](../selection) checks recall against 55 recorded failures.

The report groups feedback times by the share of files selected. I chose the thresholds of 50% and 90% after inspecting partial results. The groups describe this sample and do not predict the best cutoff for another repo. Every eligible PR counts toward the overall timing.

## Previous run on the same PRs

[previous.csv](previous.csv) is the [original 100-PR report](https://github.com/roninjin10/js-sdk/blob/82877b24f2e1ea761e28cb43bb62fd437bd2ac35/benchmarks/pr-2/history/paired.csv). The script checks both SHAs and each PR number before joining. `smithersHistory` compares the previous and current Smithers means over eligible PRs. `turboHistory` records the change in Turbo time across the two sessions. `fixedTurbo` compares the previous Turbo mean with the current Smithers mean. Neither cross-session comparison holds the machines constant. This round also warmed the vendor build on both parents and primed the agent's syntax cache. The per-run Turbo and Smithers comparison controls for runner variation within each pair.

## Reproduce the report

Run `python3 report.py` here. [paired.csv](paired.csv) shows each PR, both commit IDs, which tool ran first, the exclusions, and total, build/lint unit, vendor and affected durations in milliseconds. [observations.json](observations.json) contains the original timing records from the workflow artifacts sorted by index and arm. [edits.json](edits.json) records file counts and whether the first-parent diff touched bun.lock. Means give each PR equal weight. Ratios divide the first mean by the second. The wall comparison uses Turbo and Smithers. The feedback comparison uses the full suite and affected files. The 95th percentile uses nearest rank.

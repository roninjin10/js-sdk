# Does the agent see the first failure sooner?

```sh
bun scripts/smithers/benchmark/replay.mjs
bun scripts/smithers/benchmark/replay.mjs 8 --json
bash .github/scripts/run-private-tests.sh bun test scripts/smithers/
```

In this **four-worker simulation**, the mean time to the first failure fell
12.3%. The complete unit suite took about the same time. Both queues ran the
same 8,688 files, including all 55 failing files. Nothing ran twice.

| Metric | Previous order | Predictive order |
| --- | ---: | ---: |
| Mean first failure, 34 red runs | 6.708 s | 5.883 s |
| Median first failure | 2.597 s | 2.312 s |
| 95th percentile first failure | 19.167 s | 19.045 s |
| Mean suite duration, 67 runs | 23.620 s | 23.660 s |

Ten failures surfaced earlier, nine tied and fifteen arrived later. A few
large wins drove the mean. The classifier picked a failing file in 8 of 34
red runs. Nine of its 134 picks failed (6.7% precision, 16.4% file recall).
Non-failing picks occupied 105.6 of 5,720.5 worker seconds. All were required
work. Reordering can delay another test even when it adds no duplicate work.

## Evidence and limits

We looked at two 1,000-run windows of the upstream Web SDK PR workflow
(Nov 1–18 and Nov 19–Dec 15, 2026). We requested logs for all 48 failed
workflows plus the 30 most recent successful runs lasting over two minutes.
Four archives were missing or empty and seven lacked complete per-file
results. A workflow can fail after all unit tests pass. Revisions of one PR
can appear more than once. This sample deliberately overrepresents failures.
We tried different priority limits on the same sample and chose half the
workers as a compromise between median latency and the tail. Treat the result
as exploratory. It cannot establish a speedup across all PRs.

[history.json](history.json) contains GitHub run IDs, tested merge SHAs,
path indices, inventory pairs of path index and byte size, file durations,
first failure offsets and skips. Each run links back to
`https://github.com/TinyCloudLabs/js-sdk/actions/runs/<id>`.
For example, [this failure](https://github.com/TinyCloudLabs/js-sdk/actions/runs/49394960557)
surfaced in the edited space registration test. To rebuild from archived
logs, fetch each recorded merge object from upstream, save the original log
ZIPs as `<id>.zip` in one directory and run from the repository root.

```sh
python3 scripts/smithers/benchmark/collect.py "$LOG_DIRECTORY" > /tmp/history.json
cmp /tmp/history.json scripts/smithers/benchmark/history.json
```

The collector measures each serial file from its outer log group to the next
group or summary. For a failed file it uses the first Bun failure line,
falling back to completion. Both queues start without timing history. The
scheduler sees the first-parent diff and file sizes. The simulator then
uses recorded durations to assign work to the next free worker. This holds
file times constant and excludes setup, prediction overhead, contention,
browser tests and the GitHub queue.

## Check with real processes

Use a disposable checkout with the Web SDK and CoordinationOS vendor built.
Add a comment to `packages/web-sdk/tests/browser-session-storage.bun.ts`
(the middle file by size in the original queue). Run the following twice
in opposite order, moving `.smithers-cache/web-1-1.json` aside before each
invocation. Repeat with a deliberately failing assertion in that file.
Check the exit code, first failure, wall time and full file counts.

```sh
bun run test:web --prebuilt --jobs=4 --order=baseline
bun run test:web --prebuilt --jobs=4 --order=optimistic
```

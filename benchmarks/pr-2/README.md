# PR #2 measurements

These are the inputs for the two charts in the [pull request](https://github.com/roninjin10/js-sdk/pull/2).
To regenerate them, run `python3 render.py` here. The branch keeps measurement
artifacts outside the SDK implementation.

- `hosted.json` lists the Workspace job on master and on the PR, followed by the Web SDK job on master and on the PR. Times are seconds from job start to completion. To refresh the original measurements, use `python3 gethosted.py` with GitHub CLI. The master run used the restored Turbo configuration. The PR restored a warm Smithers build cache and ran unit tests in parallel.
- `replay.json` comes from `bun scripts/smithers/benchmark/replay.mjs 4 --json` at the repository root. See the [sampling and simulation method](../../scripts/smithers/benchmark/README.md).
- `live.json` records two runs per arm with a comment edit and two with an injected failure in `browser-session-storage.bun.ts` on a prebuilt M3 Max checkout with Bun 1.4.1. Each trial started with no timing history. We compared per-file outcomes in addition to counts. All 153 matched across arms for each input.
- `older.json` uses the same command and scheduling policy with `older-history.json` substituted for `history.json` in a disposable checkout. We looked at 1,374 October workflow runs and requested logs for 25 failed workflows and 30 long successful workflows. Thirty-two had usable data. We excluded 22 missing or incomplete logs and one run with timestamps less than a millisecond apart that rounded to zero duration. Only two contained failing unit tests. Their first diagnostics shifted by 25 ms later and 2 ms earlier.

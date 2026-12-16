# Which Web SDK tests an agent would run

| Replay | Previous selection | New selection | Full suites selected | Recorded failures selected |
| --- | ---: | ---: | ---: | ---: |
| 100 consecutive merged PRs | 15,030 | 7,289 | 17 of 100 | No failures in the paired run |
| 67 earlier workflow runs | 8,688 | 7,491 | 14 of 67 | 55 of 55 across 34 failing runs |

The first row measures test files selected on each [paired benchmark](../history) merge. The old command selected every file. The new command selected fewer files on 83 PRs. Median selection was 19 files and the mean was 72.89. Counts include files whose tests may skip at runtime. These are static selections. No test process or build was timed in this replay.

The second row checks for lost failures. Each run uses its own recorded merge tree, changed paths, test inventory and failure labels. These runs also informed earlier work on the classifier. They overlap the first sample in time. Do not add the rows together or treat the results as proof of future coverage. CI keeps running the complete Web SDK suite wherever the job applies.

## Reproduce the counts

Use Bun 1.4.5 and three disposable checkouts of this repository. In the first two, check out [069ac88](https://github.com/roninjin10/js-sdk/commit/069ac88f92d3118bf31db456b30abee17dcdd107) and [fc6053c](https://github.com/roninjin10/js-sdk/commit/fc6053c5412aadd957d07c2a0bdc29716fbd23f9). Run `bun install --frozen-lockfile --ignore-scripts` in each. The third checkout must have all the Git objects in the commit column of [selection.csv](selection.csv). GitHub can discard temporary PR merge commits, so some historical objects may require an existing local clone.

Use the second checkout's installed dependencies for the third via a node_modules symlink. This holds the parser and external dependency tree constant across both selectors. The historical source files, manifests and TypeScript configuration change with each checkout. Specific historical installs and generated dist directories may yield different resolutions.

```sh
bun replay.mjs /path/to/previous /path/to/revised /path/to/disposable
```

The script detaches the third checkout at each revision and rewrites selection.csv next to the script. For the 100 PRs it uses each merge's first-parent diff with rename detection disabled and the same four test globs as the runner. For the 67 workflow runs it uses [the recorded inputs](https://github.com/roninjin10/js-sdk/blob/fc6053c5412aadd957d07c2a0bdc29716fbd23f9/scripts/smithers/benchmark/history.json). Each row checks that the inventory exists, that no edited test is omitted and that the selector returned distinct test paths. The missed column counts recorded failing files left out of the selection.

## Cache regression on PR 1256

The [original result](../history/paired.csv) includes one slowdown. On an M3 Max with Bun 1.4.1 and Node 20.19.4, I compared [069ac88](https://github.com/roninjin10/js-sdk/commit/069ac88f92d3118bf31db456b30abee17dcdd107) with [f92ee77](https://github.com/roninjin10/js-sdk/commit/f92ee77508f35ef108ca71608252575235f8efa2) against that same change. Each runner first built parent c99d4d3b18d8bd0d3cca44834899aba9446680a9 with dependencies installed. The revised warmup also populated the new vendor target. I applied merge 03484c5ba31d172b66389f81b312915c305c292c and timed one `bun scripts/smithers.mjs check` per runner. The command ran 20 tasks in 100.68 seconds before and one in 3.79 seconds after, with 19 hits. The timed command excludes installation, the vendor build and tests. This is a single regression check and does not change the original GitHub mean.

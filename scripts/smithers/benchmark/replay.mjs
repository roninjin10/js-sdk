import assert from "node:assert/strict";
import { schedule } from "../order.mjs";
import { shard } from "../impact.mjs";
import history from "./history.json" with { type: "json" };

export function simulate(queue, jobs, results) {
  const lanes = Array(jobs).fill(0);
  let first = Infinity;
  for (const file of queue) {
    const lane = lanes.indexOf(Math.min(...lanes));
    const { duration, failure } = results.get(file);
    if (failure != null) first = Math.min(first, lanes[lane] + failure);
    lanes[lane] += duration;
  }
  return { first: Number.isFinite(first) ? first : null, wall: Math.max(...lanes) };
}

export function replay(run, jobs) {
  const entries = history.inventories[run.inventory].map(([i, bytes]) => [history.paths[i], bytes]);
  const sizes = new Map(entries);
  const files = shard([...sizes.keys()], "1/1", file => sizes.get(file));
  const inputs = {
    jobs, changed: run.changed.map(i => history.paths[i]),
    estimate: file => 100 + sizes.get(file) / 50, failed: () => false,
  };
  // Only information available before checkout finishes enters the scheduler.
  const baseline = schedule(files, { ...inputs, order: "baseline" });
  const optimistic = schedule(files, { ...inputs, order: "optimistic" });
  for (const plan of [baseline, optimistic]) {
    assert.deepEqual([...plan.queue].sort(), entries.map(([path]) => path).sort());
  }
  const results = new Map(entries.map(([file], i) =>
    [file, { duration: run.ms[i], failure: run.failures[i] }]));
  const hits = optimistic.predictions.filter(file => results.get(file).failure != null);
  const misses = optimistic.predictions.filter(file => results.get(file).failure == null);
  return {
    id: run.id, files: entries.length, failures: Object.keys(run.failures).length,
    baseline: simulate(baseline.queue, jobs, results),
    optimistic: simulate(optimistic.queue, jobs, results),
    predictions: optimistic.predictions.length, hits: hits.length,
    greenPriorityMs: misses.reduce((n, file) => n + results.get(file).duration, 0),
    workerMs: run.ms.reduce((a, b) => a + b, 0),
  };
}

export const allRuns = jobs => history.runs.map(run => replay(run, jobs));

if (import.meta.main) {
  const jobs = Number(process.argv[2] ?? 4);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 128) throw Error("Expected 1..128 workers");
  const rows = allRuns(jobs);
  if (process.argv.includes("--json")) console.log(JSON.stringify(rows, null, 2));
  else {
    const red = rows.filter(row => row.failures);
    const sum = key => rows.reduce((n, row) => n + row[key], 0);
    console.log(rows.length, "runs,", red.length, "red,", sum("files"), "files,", jobs, "workers");
    for (const arm of ["baseline", "optimistic"]) {
      const first = red.map(row => row[arm].first).sort((a,b) => a - b);
      const wall = rows.map(row => row[arm].wall);
      const mean = a => Math.round(a.reduce((x,y) => x+y, 0) / a.length);
      const median = mean([first[(first.length-1)>>1], first[first.length>>1]]);
      console.log(arm, "first failure ms mean", mean(first), "median", median, "p95",
        first[Math.ceil(first.length * .95)-1], "mean suite ms", mean(wall));
    }
    console.log("Earlier / tied / later", ...[-1,0,1].map(sign =>
      red.filter(r => Math.sign(r.optimistic.first - r.baseline.first) === sign).length));
    console.log("Hits", sum("hits"), "of", sum("predictions"), "predictions,", sum("failures"),
      "failed files,", red.filter(row => row.hits).length, "red runs with a hit");
    console.log("Non-failing priority work", sum("greenPriorityMs"), "ms of", sum("workerMs"), "worker ms per arm");
  }
}

import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { allRuns, simulate } from "./benchmark/replay.mjs";
import { schedule } from "./order.mjs";

const files = ["large", "middle", "unrelated", "small", "session"].map(name =>
  "packages/web-sdk/tests/" + name + ".test.ts");
const options = {
  estimate: file => 10 - files.indexOf(file), failed: () => false,
  changed: [files[4]], jobs: 2, order: "optimistic",
};

test("an edited test runs early without displacing a prior failure", () => {
  const plan = schedule(files, options);
  expect(plan.predictions).toEqual([files[4]]);
  expect(plan.queue).toEqual([files[4], ...files.slice(0, 4)]);
  const prior = schedule(files, { ...options, failed: f => f === files[2] });
  expect(prior.queue).toEqual([files[2], files[0], files[1], files[3], files[4]]);
  expect(schedule(files, { ...options, changed: ["packages/web-sdk/src/session.ts"] })
    .predictions).toEqual([files[4]]);
});

test("control, empty diff, malformed features and fully parallel plans preserve ordinary order", () => {
  for (const override of [{ order: "baseline" }, { changed: [] }, { changed: undefined },
    { changed: [null] }, { jobs: files.length }]) {
    expect(schedule(files, { ...options, ...override })).toEqual({ queue: files, predictions: [] });
  }
  expect(() => schedule(files, { ...options, order: "typo" })).toThrow("Expected --order");
});

test("simulation reports the earliest diagnostic, then drains every lane", () => {
  const result = simulate(["a", "b", "c"], 2, new Map([
    ["a", { duration: 80, failure: 60 }], ["b", { duration: 20 }],
    ["c", { duration: 100, failure: 10 }],
  ]));
  expect(result).toEqual({ first: 30, wall: 120 });
});

test("historical replay keeps every inventory and failure in both queues", () => {
  const runs = allRuns(4);
  expect(runs).toHaveLength(67);
  expect(runs.filter(run => run.failures)).toHaveLength(34);
  for (const run of runs) {
    expect(run.predictions).toBeLessThanOrEqual(2);
    for (const arm of [run.baseline, run.optimistic]) {
      expect(arm.first != null).toBe(run.failures > 0);
      expect(arm.wall * 4).toBeGreaterThanOrEqual(run.workerMs);
    }
  }
});

test("without Git history the real runner still executes every file and exits red", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smithers-priority-"));
  try {
    mkdirSync(join(cwd, ".github/scripts"), { recursive: true });
    writeFileSync(join(cwd, ".github/scripts/run-private-tests.sh"), 'exec "$@"\n');
    mkdirSync(join(cwd, "packages/web-sdk/tests"), { recursive: true });
    for (const [i, file] of files.entries()) {
      writeFileSync(join(cwd, file), 'import {test,expect} from "bun:test"; test("probe",()=>expect(' + i + ').toBeGreaterThan(0));');
    }
    const run = Bun.spawnSync(["bun", resolve("scripts/smithers/web-tests.mjs"),
      "--prebuilt", "--base=absent", "--jobs=2"], { cwd });
    expect(run.exitCode).toBe(1);
    expect(run.stderr.toString()).toContain("Change list unavailable");
    expect(run.stdout.toString()).toContain("Passed 4, skipped 0, failed 1");
    expect(run.stdout.toString()).toContain("first failure");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("CI predictions use only the merge diff, local predictions include edits", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smithers-merge-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd });
    git("init", "-q");
    const commit = () => git("-c", "user.name=test", "-c", "user.email=test@example.org",
      "-c", "commit.gpgsign=false", "commit", "-qm", "test");
    writeFileSync(join(cwd, "a.ts"), "base");
    git("add", "a.ts");
    commit();
    writeFileSync(join(cwd, "b.ts"), "merged");
    git("add", "b.ts");
    commit();
    writeFileSync(join(cwd, "a.ts"), "dirty");
    writeFileSync(join(cwd, "c.ts"), "untracked");
    const script = 'import {changes} from ' + JSON.stringify(resolve("scripts/smithers/impact.mjs")) +
      '; console.log(JSON.stringify([changes("HEAD^",true), changes("HEAD")]))';
    const output = execFileSync("bun", ["-e", script], { cwd, encoding: "utf8" });
    expect(JSON.parse(output)).toEqual([["b.ts"], ["a.ts", "c.ts"]]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

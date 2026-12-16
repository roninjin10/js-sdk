"""Matched PR workloads on ephemeral GitHub-hosted runners."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

source = Path(os.environ["GITHUB_WORKSPACE"])
scratch = Path(os.environ["RUNNER_TEMP"])
here = source / "benchmarks/history"
output = scratch / "results"
output.mkdir(exist_ok=True)
arms = ["turbo", "smithers"]
batch = int(sys.argv[1])
sample = json.loads((here / "sample.json").read_text())
cases = list(enumerate(sample))[5 * batch:5 * (batch + 1)]
assert cases and len(sample) == 100
logs = scratch / "command.log"


def git(path, *args):
    return subprocess.check_output(["git", *args], cwd=path, text=True).strip()


def checkout(arm, sha):
    # Every checkout below is a throwaway clone, never the Actions checkout.
    path = roots[arm]
    git(path, "checkout", "--quiet", "--force", "--detach", sha)
    assert git(path, "rev-parse", "HEAD") == sha
    if arm == "smithers":
        # Both arms keep the historical root manifest and frozen lock.
        # Install the runner separately so historical SDK versions cannot drift.
        web = path / "packages/web-sdk/package.json"
        lint = '"lint": "eslint --ext .ts src/"'
        text = web.read_text()
        assert text.count(lint) == 1
        web.write_text(text.replace(lint, lint[:-1] + ' --cache --cache-strategy content --cache-location ../../.smithers-cache/web-eslint"'))
    return path


def command(row, key, args, path, **extra):
    env = dict(os.environ, GITHUB_WORKSPACE=str(path), TURBO_CACHE="local:rw",
               TURBO_TELEMETRY_DISABLED="1", NODE_OPTIONS="--max-old-space-size=6144")
    env.update(extra)
    t = time.monotonic()
    with logs.open("wb") as fp:
        result = subprocess.run(["bash", "-eo", "pipefail", "-c", args], cwd=path, env=env,
                                stdout=fp, stderr=subprocess.STDOUT, timeout=1500)
    row[key] = round((time.monotonic() - t) * 1000)
    print(row["pr"], row["arm"], key, row[key], "ms", result.returncode, flush=True)
    log = logs.read_text(errors="replace")
    if result.returncode:
        print("\n".join("  | " + s[:300] for s in log.splitlines()[-25:]), flush=True)
        raise RuntimeError(key + " failed")
    return log


def build(row, path, warm):
    step = "parent" if warm else "head"
    if not warm and row["arm"] == "smithers":
        command(row, "syntax", "bun scripts/smithers/impact.mjs HEAD^", path)
    command(row, step + "Install", "bun install --frozen-lockfile", path)
    if not warm:
        command(row, "floor", "node --test .github/scripts/check-node-floor.test.mjs && bun run check:node-floor", path)
    task = "bun run build && bun run lint" if row["arm"] == "turbo" else "bun scripts/smithers.mjs check"
    log = command(row, step + "BuildLint", task, path, BUILD_SETUP_ENABLED="true")
    row[step + "Cache"] = re.findall(r"(?:Cached: +\d+ cached, \d+ total|\[smithers\] \d+ ran, \d+ cached \(\d+ restored\))", log)
    vendor = ("bun run --cwd packages/web-sdk build:coordinationos-vendor" if row["arm"] == "turbo" else
              "bun scripts/smithers.mjs build --filter=@tinycloud/web-sdk... --with-vendor")
    if warm:
        command(row, "parentVendor", vendor, path, BUILD_SETUP_ENABLED="true")
        if row["arm"] == "smithers":
            # Only prefill the syntax cache. All paths are resolved again on the head.
            prime = """bun -e 'import {explain} from "./scripts/smithers/impact.mjs";
const tests = ["*.test.ts", "*.test.js", "*.bun.ts", "ui/*.test.ts"].flatMap(p =>
  [...new Bun.Glob("packages/web-sdk/tests/" + p).scanSync(".")]);
const result = await explain(tests, [".changeset/prime.md"]);
if (result.full) throw Error(result.full);'"""
            command(row, "parentSyntax", prime, path)
        return
    command(row, "smoke", "bun run smoke:cli-node20 && bun run --cwd apps/manage-key-reference-clients typecheck && bun run --cwd apps/manage-key-reference-clients test", path)
    command(row, "exports", "node --test .github/scripts/check-package-exports-exist.test.mjs && node .github/scripts/check-package-exports-exist.mjs packages/web-sdk", path)
    log = command(row, "vendor", vendor, path, BUILD_SETUP_ENABLED="true")
    row["vendorCache"] = re.findall(r"\[smithers\] .* cached .*", log)
    row["vendorRan"] = "run @tinycloud/web-sdk#build:coordinationos-vendor" in log
    if row["arm"] == "turbo":
        test = "cd packages/web-sdk && bash " + str(here / "serial.sh")
    else:
        (path / ".smithers-cache/web-1-1.json").unlink(missing_ok=True)
        test = "bun scripts/smithers/web-tests.mjs --prebuilt --jobs=4 --base=HEAD^"
    log = command(row, "tests", test, path, BUN_JSC_useConcurrentJIT="0", OPENCREDENTIALS_FIXTURE_OPTIONAL="1")
    results = sorted(re.findall(r"^(PASS|SKIP|FAIL) (?:packages/web-sdk/)?(tests/[^\n]+\.[tj]s)$", log, re.M))
    assert len(results) > 100 and len(results) == len(set(p for _, p in results))
    row["inventory"] = hashlib.sha256(json.dumps(results).encode()).hexdigest()
    row["files"] = len(results)
    row["skips"] = [p for status, p in results if status == "SKIP"]
    return results


def affected(row, path, results):
    # Only Git's input list differs in this throwaway copy. This omits the benchmark overlay,
    # including the ESLint change and runner files, from the diff shown to the selector.
    original = (path / "scripts/smithers/web-tests.mjs").read_text()
    needle = 'changes(values.base, !values.affected && process.env.GITHUB_ACTIONS === "true")'
    assert original.count(needle) == 1
    replay = path / "scripts/smithers/replay-merge.mjs"
    replay.write_text(original.replace(needle, "changes(values.base, true)"))
    (path / ".smithers-cache/web-1-1.json").unlink(missing_ok=True)
    log = command(row, "affected", "bun scripts/smithers/replay-merge.mjs --prebuilt --affected --jobs=4 --base=HEAD^", path,
                  BUN_JSC_useConcurrentJIT="0", OPENCREDENTIALS_FIXTURE_OPTIONAL="1")
    subset = sorted(re.findall(r"^(PASS|SKIP|FAIL) packages/web-sdk/(tests/[^\n]+\.[tj]s)$", log, re.M))
    count, total = map(int, re.search(r"Web SDK: (\d+)/(\d+) files", log).groups())
    assert count == len(subset) == len(set(subset)) and total == len(results) and set(subset) <= set(results)
    row["selected"] = count
    row["selectedDigest"] = hashlib.sha256(json.dumps(subset).encode()).hexdigest()
    row["selectedSkips"] = [p for status, p in subset if status == "SKIP"]


roots = {}
for arm in arms:
    path = scratch / ("trial-" + arm)
    git(source, "clone", "-q", "--shared", "--no-checkout", str(source), str(path))
    roots[arm] = path
    if (source / "target").exists():
        subprocess.run(["cp", "-a", "--reflink=auto", str(source / "target"), str(path / "target")], check=True)
    if arm == "smithers":
        (path / "scripts").mkdir(exist_ok=True)
        shutil.copy(source / "scripts/smithers.mjs", path / "scripts")
        shutil.copytree(source / "scripts/smithers", path / "scripts/smithers")
        (path / "scripts/smithers/node_modules").symlink_to(source / "node_modules", target_is_directory=True)

for i, case in cases:
    for arm in arms[::1 if i % 2 == 0 else -1]:
        row = dict(case, arm=arm, index=i, batch=batch, run=os.environ["GITHUB_RUN_ID"])
        try:
            assert git(source, "rev-parse", case["head"] + "^1") == case["parent"]
            assert git(source, "merge-base", case["head"], "dc0ef24c5d85d5bb711ac264ff5e1df8f77e39cc") == case["head"]
            build(row, checkout(arm, case["parent"]), True)
            path = checkout(arm, case["head"])
            start = time.monotonic()
            results = build(row, path, False)
            row["wall"] = round((time.monotonic() - start) * 1000)
            if arm == "smithers":
                affected(row, path, results)
        except Exception as error:
            row["error"] = str(error)[:200]
        (output / f"{i}-{arm}.json").write_text(json.dumps(row) + "\n")
        print("MEASURE " + json.dumps(row), flush=True)
        print("free GB", shutil.disk_usage(scratch).free // 10**9, flush=True)

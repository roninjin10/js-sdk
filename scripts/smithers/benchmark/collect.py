"""Convert downloaded GitHub Actions log ZIPs into offline replay data.

Run at the repo root. Name each archive <run-id>.zip. Fetch missing synthetic
merge SHAs from TinyCloudLabs/js-sdk before running this script again.
"""
import datetime
import json
import pathlib
import re
import subprocess
import sys
import zipfile


def git(*args):
    return subprocess.check_output(["git", *args]).decode()


def stamp(line):
    return datetime.datetime.fromisoformat(line[:26])


def ms(start, end):
    return round((end - start).total_seconds() * 1000)


def extract(archive):
    with zipfile.ZipFile(archive) as log:
        text = log.read("0_Run web-sdk test files.txt").decode(errors="replace")
    sha = re.search(r"git log -1 --format=%H\n.{29}([a-f0-9]{40})", text)[1]
    groups, outcomes = {}, {}
    stop = None
    for line in text.splitlines():
        event = line[29:]
        match = re.fullmatch(r"##\[group\](tests/.*\.[jt]s)", event)
        if match:
            file = match[1]
            assert file not in groups
            groups[file] = [stamp(line), None]
        elif groups and not stop and event.startswith("(fail)"):
            groups[file][1] = groups[file][1] or stamp(line)
        elif re.fullmatch(r"Passed \d+, skipped \d+, failed \d+", event):
            stop = stamp(line)
        elif stop:
            result = re.fullmatch(r"(PASS|FAIL|SKIP) (tests/.*\.[jt]s)", event)
            if result:
                outcomes[result[2]] = result[1]
    if not stop or not groups or groups.keys() != outcomes.keys():
        raise ValueError("incomplete inventory")
    sizes = {}
    for row in git("ls-tree", "-rl", sha, "packages/web-sdk/tests").splitlines():
        meta, path = row.split("\t", 1)
        sizes[path] = int(meta.split()[-1])
    records = []
    for file, (start, failure) in reversed(list(groups.items())):
        path = "packages/web-sdk/" + file
        duration = ms(start, stop)
        assert duration > 0
        offset = ms(start, failure or stop) if outcomes[file] == "FAIL" else None
        records.append((path, sizes[path], duration, offset, outcomes[file] == "SKIP"))
        stop = start
    changed = git("diff", "--name-only", "--no-renames", "-z", sha + "^1", sha, "--").strip("\0").split("\0")
    return dict(id=int(archive.stem), merge=sha, changed=changed, records=records[::-1])


runs = []
for archive in sorted(pathlib.Path(sys.argv[1]).glob("*.zip")):
    try:
        runs.append(extract(archive))
    except (ValueError, KeyError, TypeError, zipfile.BadZipFile) as error:
        print("Excluded", archive.stem, error, file=sys.stderr)
# Share repeated path and file-size inventories across runs.
paths = sorted({row[0] for run in runs for row in run["records"]} | {f for run in runs for f in run["changed"]})
index = {name: i for i, name in enumerate(paths)}
inventories = []
for run in runs:
    run["changed"] = [index[f] for f in run["changed"]]
    records = run.pop("records")
    inventory = [[index[file], size] for file, size, *_ in records]
    if inventory not in inventories:
        inventories.append(inventory)
    run["inventory"] = inventories.index(inventory)
    run["ms"] = [r[2] for r in records]
    run["failures"] = {i: r[3] for i, r in enumerate(records) if r[3] is not None}
    run["skips"] = [i for i, r in enumerate(records) if r[4]]
print("{")
for key, rows in [("paths", paths), ("inventories", inventories), ("runs", runs)]:
    print(f'  "{key}": [')
    print(",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in rows))
    print("  ]" + ("," if key != "runs" else ""))
print("}")

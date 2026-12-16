"""Rebuild the 100-PR report with Python 3.10+ from the pinned JSON files."""
import csv
import json
from math import ceil
from pathlib import Path
from statistics import mean, median

def read(name):
    return json.loads(Path(name + ".json").read_text())

sample = read("sample")
assert len(sample) == len({r["pr"] for r in sample}) == 100
records = read("previous")
series = {
    "turbo": [r for r in records if r["arm"] == "turbo"],
    "before": [r for r in records if r["arm"] == "smithers"],
    "scheduler": read("scheduler"),
    "github": read("github"),
    "mac": read("mac"),
    "m5": read("m5"),
}
for name, rows in series.items():
    assert len(rows) == len(sample)
    rows.sort(key=lambda r: r["index"])
    for i, (row, target) in enumerate(zip(rows, sample)):
        assert row["index"] == i and all(row[k] == v for k, v in target.items())
        assert not row.get("error"), (name, row)
        assert all(row[k] == series["before"][i][k] for k in ("files", "inventory", "skips"))
        if name in {"scheduler", "github", "mac", "m5"}:
            assert row["counts"]["fail"] == 0
            assert sorted(x.split()[0] for x in row["phases"] if x.startswith("ci#")) == [
                "ci#cli", "ci#exports", "ci#node-floor", "ci#reference", "ci#web"]

def stats(rows):
    t = [r["wall"] / 1000 for r in rows]
    return dict(n=len(t), mean=mean(t), median=median(t), p95=sorted(t)[ceil(len(t)*.95)-1],
                under30=sum(x < 30 for x in t), files=sum(r["files"] for r in rows))

summary = {name: stats(rows) for name, rows in series.items()}
for name in ["scheduler", "github", "mac", "m5"]:
    rows = series[name]
    for ran in [True, False]:
        group = [r for r in rows if ("@tinycloud/web-sdk#build" in r["ran"]) == ran]
        if group:
            summary[name + ("Rebuilt" if ran else "Reused")] = stats(group)
    summary[name]["web_mean"] = mean(int(s.split()[1][:-2])/1000 for r in rows
                                    for s in r["phases"] if s.startswith("ci#web "))
summary["github"]["faster_than_before"] = sum(r["wall"] < old["wall"]
    for r, old in zip(series["github"], series["before"]))
summary["case_counts_differ"] = [a["pr"] for a,b,c,d in zip(series["scheduler"],series["github"],series["mac"],series["m5"])
                                  if a["counts"] != b["counts"] or a["counts"] != c["counts"] or a["counts"] != d["counts"]]
for name in ["control", "pilot"]:
    rows = read(name)
    rerun = [series["mac"][r["index"]] for r in rows]
    for r, final in zip(rows, rerun):
        assert not r.get("error") and all(r[k] == final[k] for k in ["pr","parent","head","inventory","counts"])
    summary[name] = stats(rows)
    summary[name + "Final"] = stats(rerun)
Path("summary.json").write_text(json.dumps(summary, indent=2) + "\n")
with open("timings.csv", "w", newline="") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow(["pr","parent","head","files"] + [name + "_ms" for name in series] +
               ["github_web_rebuilt","mac_web_rebuilt","m5_web_rebuilt","inventory_sha256"])
    for i,r in enumerate(series["github"]):
        w.writerow([r[k] for k in ("pr","parent","head","files")] +
                   [rows[i]["wall"] for rows in series.values()] +
                   ["@tinycloud/web-sdk#build" in series[name][i]["ran"] for name in ["github","mac","m5"]] + [r["inventory"]])

svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="960" height="492" viewBox="0 0 960 492" role="img">',
       '<title>Time to complete the full SDK checks across 100 historical PRs</title>',
       '<rect width="960" height="492" rx="16" fill="#f6f8fa"/>',
       '<g font-family="system-ui, sans-serif" fill="#172d40">']
def text(x,y,content,size=16,weight=450):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}">{content}</text>')
text(28,38,"Mean time per PR on GitHub Actions",23,700)
text(28,65,"Same 100 merges on Ubuntu 24.04  ·  Each run starts with the first parent built",16)
for i, (key,title,color) in enumerate([
        ("turbo","Turbo + serial tests","#8796a6"),
        ("before","Previous Smithers","#52799b"),
        ("scheduler","Parallel checks","#187baa"),
        ("github","Final Smithers","#077860")]):
    t = summary[key]["mean"]
    y = 82+i*36
    text(28,y+19,title)
    svg.append(f'<rect x="236" y="{y}" width="{3*t:.1f}" height="24" rx="4" fill="{color}"/>')
    text(246+3*t,y+19,f"{t:.1f}s",17,650)
text(28,257,"Final Smithers run by PR",21,700)
text(28,281,"GitHub Actions  ·  Time in seconds, oldest merge first",15)
peak = ceil(max(r["wall"] for r in series["github"])/100000)*100
for t in (0,peak//2,peak):
    y=425-120*t/peak
    text(30,y+5,t,14)
    svg.append(f'<path d="M70 {y} H930" stroke="#cbd4de"/>')
for i,r in enumerate(series["github"]):
    h=r["wall"]*.12/peak
    color="#915114" if "@tinycloud/web-sdk#build" in r["ran"] else "#077860"
    svg.append(f'<rect x="{73+i*8.55:.2f}" y="{425-h:.2f}" height="{h:.2f}" width="6" fill="{color}"><title>#{r["pr"]} {r["wall"]/1000:.1f}s</title></rect>')
for x,color,msg in [(75,"#077860","Web build reused"),(308,"#915114","Web build reran")]:
    svg.append(f'<rect x="{x}" y="449" width="14" height="14" fill="{color}"/>')
    text(x+24,462,msg,15)
text(530,462,"Excludes queue, setup, warmup and browser tests",15)
Path("timings.svg").write_text("\n".join(svg + ["</g></svg>"]) + "\n")

stock, optimized = read("stock-air"), read("opt-air")
for k, size in [("build", 340), ("vendor", 343)]:
    assert len(stock[k]) == size and stock[k] == optimized[k]
for entry in read("entries"):
    old, new = entry["before"], entry["after"]
    assert sorted(k for k in set(old) | set(new) if old.get(k) != new.get(k)) == entry["diff"]
before, after = read("m3-1350")
assert sorted(p for p in set(before) | set(after) if before.get(p) != after.get(p)) == [
    "feed/index.cjs", "feed/index.cjs.map", "feed/index.js", "feed/index.js.map", "index.d.cts", "index.d.ts"]
for path, (a,b) in read("declarations").items():
    assert before[path]["digest"] == a["digest"] and after[path]["digest"] == b["digest"]
    assert a["bytes"] == b["bytes"] and a["sortedLines"] == b["sortedLines"]
assert read("m3-1350") == read("m5-1350")

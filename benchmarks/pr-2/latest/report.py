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
series = {"turbo": read("turbo"), "smithers": read("smithers")}
for name, rows in series.items():
    assert len(rows) == len(sample)
    rows.sort(key=lambda r: r["index"])
    for i, (row, target) in enumerate(zip(rows, sample)):
        assert row["index"] == i and all(row[k] == v for k, v in target.items())
        assert not row.get("error"), (name, row)
        assert all(row[k] == series["turbo"][i][k] for k in ("files", "inventory", "skips"))
        if name == "smithers":
            assert row["counts"]["fail"] == 0 and row["counts"]["pass"] > 1000
            assert row["parentCI"] > 0 and row["wall"] >= sum(row[x] for x in ("syntax", "headInstall", "checks"))
            assert row["files"] == row["executed"] + len(set(row["reused"]))
            assert len(row["reused"]) == len(set(row["reused"]))
            assert not any(".integration." in file for file in row["reused"])
            assert not row["reused"] or (row["audited"] and row["audit"] > 0)
            assert set(row["verified"]) <= {"ci#cli", "ci#reference"}
            assert "ci#cli" not in row["verified"] or row["auditCli"] > 0
            assert "ci#reference" not in row["verified"] or row["auditReference"] > 0
            assert sorted(x.split()[0] for x in row["phases"] if x.startswith("ci#")) == [
                "ci#cli", "ci#exports", "ci#node-floor", "ci#reference", "ci#tests"]

def stats(rows):
    t = [r["wall"] / 1000 for r in rows]
    return dict(n=len(t), mean=mean(t), median=median(t), p95=sorted(t)[ceil(len(t)*.95)-1],
                under30=sum(x < 30 for x in t), files=sum(r["files"] for r in rows))

summary = {name: stats(rows) for name, rows in series.items()}
rows = series["smithers"]
assert len({r["run"] for r in rows}) == 1
summary["smithers"].update(
    executed=sum(r["executed"] for r in rows),
    reused=sum(len(r["reused"]) for r in rows),
    web_audits=sum(bool(r.get("audited")) for r in rows),
    cli_audits=sum("ci#cli" in r["verified"] for r in rows),
    reference_audits=sum("ci#reference" in r["verified"] for r in rows),
    ratio=summary["turbo"]["mean"] / summary["smithers"]["mean"])
for ran in [True,False]:
    group = [r for r in rows if ("@tinycloud/web-sdk#build" in r["ran"]) == ran]
    if group:
        summary["webRebuilt" if ran else "webReused"] = stats(group)
summary["smithers"]["faster_than_turbo"] = sum(r["wall"] < b["wall"] for r,b in zip(rows,series["turbo"]))
Path("summary.json").write_text(json.dumps(summary, indent=2) + "\n")
with open("timings.csv", "w", newline="") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow(["pr","parent","head","files"] + [name + "_ms" for name in series] +
               ["web_rebuilt","web_executed","web_reused","web_audit_ms","cli_audit_ms","reference_audit_ms","inventory_sha256"])
    for i,r in enumerate(series["smithers"]):
        w.writerow([r[k] for k in ("pr","parent","head","files")] +
                   [rows[i]["wall"] for rows in series.values()] +
                   ["@tinycloud/web-sdk#build" in r["ran"], r["executed"], len(r["reused"]), r.get("audit",0),
                    r.get("auditCli",0), r.get("auditReference",0), r["inventory"]])

svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="960" height="420" viewBox="0 0 960 420" role="img">',
       '<title>Warm SDK checks across 100 historical PRs</title>',
       '<rect width="960" height="420" rx="16" fill="#f6f8fa"/>',
       '<g font-family="system-ui, sans-serif" fill="#172d40">']
def text(x,y,content,size=16,weight=450):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}">{content}</text>')
text(28,38,"Mean time per PR on GitHub Actions",23,700)
text(28,65,"100 merges  ·  Ubuntu 24.04  ·  Turbo on x64, incremental Smithers on Arm64",16)
for i, (key,title,color) in enumerate([
        ("turbo","Turbo + serial tests","#8796a6"),
        ("smithers","Smithers incremental","#077860")]):
    t = summary[key]["mean"]
    y = 82+i*36
    text(28,y+19,title)
    svg.append(f'<rect x="236" y="{y}" width="{3*t:.1f}" height="24" rx="4" fill="{color}"/>')
    text(246+3*t,y+19,f"{t:.1f}s",17,650)
text(28,185,"Smithers by PR",21,700)
text(28,209,"Seconds per merge, oldest first",15)
peak = ceil(max(r["wall"] for r in series["smithers"])/100000)*100
for t in (0,peak//2,peak):
    y=353-120*t/peak
    text(30,y+5,t,14)
    svg.append(f'<path d="M70 {y} H930" stroke="#cbd4de"/>')
line = 353 - 120 * 30 / peak
svg.append(f'<path d="M70 {line} H930" stroke="#475569" stroke-dasharray="4,4"/>')
text(30,line+4,30,13)
for i,r in enumerate(series["smithers"]):
    h=r["wall"]*.12/peak
    color="#915114" if "@tinycloud/web-sdk#build" in r["ran"] else "#077860"
    svg.append(f'<rect x="{73+i*8.55:.2f}" y="{353-h:.2f}" height="{h:.2f}" width="6" fill="{color}"><title>#{r["pr"]} {r["wall"]/1000:.1f}s</title></rect>')
for x,color,msg in [(75,"#077860","Web build reused"),(308,"#915114","Web build reran")]:
    svg.append(f'<rect x="{x}" y="377" width="14" height="14" fill="{color}"/>')
    text(x+24,390,msg,15)
text(530,390,"Excludes setup, warmup, audits and browser tests",15)
Path("timings.svg").write_text("\n".join(svg + ["</g></svg>"]) + "\n")

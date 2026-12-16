"""One paired result per merged PR. Do not replace failed cases by retries."""
import collections
import csv
import json
import math
from pathlib import Path
import statistics
import sys

arms = ["turbo", "smithers"]
sample = json.loads(Path("sample.json").read_text())
rows = json.loads(Path("observations.json").read_text())
pairs = collections.defaultdict(dict)
for row in rows:
    i = row["index"]
    assert 0 <= i < len(sample)
    assert all(row[k] == v for k, v in sample[i].items())
    arm = row["arm"]
    assert row["batch"] == i // 5
    assert arm in arms and arm not in pairs[i]
    pairs[i][arm] = row

def exclusion(pair):
    if any(a not in pair for a in arms):
        return "missing"
    a,b = [pair[k] for k in arms]
    if a["run"] != b["run"]:
        return "different runs"
    if any("error" in row for row in (a,b)):
        return " / ".join(row.get("error", "ok") for row in (a,b))
    for key in ("inventory", "files", "skips"):
        if a[key] != b[key]:
            return "mismatched " + key
    for row in (a,b):
        assert all(row[k]>0 for k in ["parentInstall", "parentBuildLint", "headInstall", "floor", "headBuildLint", "smoke", "exports", "vendor", "tests", "wall"])
        assert row["wall"] >= sum(row[k] for k in ("headBuildLint", "tests", "smoke", "vendor", "floor"))
    return ""

valid = []
reasons = collections.Counter()
with open("paired.csv", "w", newline="") as file:
    out = csv.writer(file,lineterminator="\n")
    out.writerow(["pr","parent","head","first","excluded","files","turbo_ms","smithers_ms","turbo_build_lint_ms","smithers_build_lint_ms","turbo_web_tests_ms","smithers_web_tests_ms"])
    for i, info in enumerate(sample):
        pair = pairs[i]
        why = exclusion(pair)
        if why:
            reasons[why] += 1
        else:
            valid.append(pair)
        out.writerow([info[k] for k in ("pr","parent","head")] + [arms[i%2],why,pair.get('turbo',{}).get("files","")] + [pair.get(arm,{}).get(metric,"") for metric in ("wall","headBuildLint","tests") for arm in arms])

print("Matched",len(valid),"of",len(sample),"excluded",reasons)
if not valid:
    sys.exit(1)

def p95(x):
    return sorted(x)[math.ceil(.95*len(x))-1]

def summarize(pairs, key):
    a,b = [[p[arm][key] for p in pairs] for arm in arms]
    return {"mean": [statistics.mean(x)/1000 for x in (a,b)],
            "median": [statistics.median(x)/1000 for x in (a,b)],
            "p95": [p95(x)/1000 for x in (a,b)],
            "ratio": sum(a)/sum(b), "faster": sum(y<x for x,y in zip(a,b)),
            "tied": sum(y==x for x,y in zip(a,b))}

report = {key:summarize(valid,key) for key in ["wall","headBuildLint","tests","headInstall","smoke","vendor"]}
report["n"] = len(valid)
report["files"] = sum(p["turbo"]["files"] for p in valid)
report["skips"] = sum(len(p["turbo"]["skips"]) for p in valid)
report["byFirst"] = {a:summarize([p for p in valid if p["turbo"]["index"]%2==j],"wall") for j,a in enumerate(arms) if any(p["turbo"]["index"]%2==j for p in valid)}
edits = json.loads(Path("edits.json").read_text())
assert [r["pr"] for r in edits] == [r["pr"] for r in sample]
for flag,name in [(True,"lockChanged"),(False,"lockUnchanged")]:
    selected = [p for p in valid if edits[p["turbo"]["index"]]["lock"] == flag]
    if selected:
        report[name] = {"n":len(selected), **summarize(selected, "wall")}
Path("summary.json").write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps({k:report[k] for k in ("wall","headBuildLint","tests","files","skips")},indent=2))

blue,teal,ink,gray,line = "#31589C","#007968","#152840","#50657A","#E1E8EF"
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="920" height="422" viewBox="0 0 920 422" font-family="Arial,Helvetica,sans-serif">',
       '<title>Paired PR results on GitHub Actions</title>', '<rect width="100%" height="100%" fill="#F8FAFC"/>']
def label(x,y,s,size=17,bold=False,color=ink,align="start"):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{700 if bold else 400}" text-anchor="{align}" fill="{color}">{s}</text>')
def box(x,y,w,h,c):
    svg.append(f'<rect x="{x}" y="{y}" width="{w:.2f}" height="{h}" rx="2" fill="{c}"/>')
label(24,37,f"GitHub Actions   /   {len(valid)} matched PRs",23,True)
for x,arm,c in ((611,"Turbo",blue),(748,"Smithers",teal)):
    box(x,22,16,16,c)
    label(x+24,37,arm,18,True,c)
for i,(metric,title) in enumerate([("wall","All timed steps"),("headBuildLint","Build and lint"),("tests","Web SDK unit tests")]):
    x = 24+i*299
    label(x,80,title,17,True)
    a,b = report[metric]["mean"]
    for j,val in enumerate([a,b]):
        y=96+32*j
        box(x,y,182,21,line)
        box(x,y,182*val/max(report["wall"]["mean"]),21,[blue,teal][j])
        label(x+264,y+17,f"{val:.1f}s",18,True,[blue,teal][j],"end")
label(24,183,"Mean elapsed seconds. Both runners warmed on each PR’s parent.",16,False,gray)
box(24,200,872,1,line)
label(24,232,"Time saved per PR",19,True)
wins=report["wall"]["faster"]
label(896,232,f"Smithers finished sooner on {wins} of {len(valid)} PRs",17,True,teal,"end")
diffs=[(p["turbo"]["wall"]-p["smithers"]["wall"])/1000 for p in valid]
high,low=max(5,max(diffs)),min(-5,min(diffs))
scale=94/(high-low)
base=258+high*scale
box(24,base,872,1,gray)
for i,d in enumerate(diffs):
    gap=871/len(diffs)
    box(24+i*gap,base-max(0,d*scale),max(1,gap-1.8),max(1,abs(d)*scale),teal if d>=0 else blue)
label(24,382,"Oldest",15,False,gray)
label(895,382,"Newest",15,False,gray,"end")
label(460,382,f"Largest gain {max(diffs):.1f}s   /   Largest delay {max(0,-min(diffs)):.1f}s",16,False,ink,"middle")
label(460,407,"One bar per PR in merge order. Bars below zero favor Turbo.",15,False,gray,"middle")
Path("paired.svg").write_text("\n".join(svg+["</svg>"])+"\n")

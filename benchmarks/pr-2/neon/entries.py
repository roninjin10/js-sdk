"""Rebuild the four entry comparisons in a fresh clone. Pass a local path to a full SDK checkout."""
import hashlib,json,subprocess as sp,os,sys,tempfile
from pathlib import Path
here=Path(__file__).resolve().parent
s=json.loads((here/"sample.json").read_text())
with_tmp=tempfile.TemporaryDirectory()
sp.run(["git","clone","--no-checkout","--shared",str(Path(sys.argv[1]).resolve()),with_tmp.name],check=True)
os.chdir(with_tmp.name)
def call(args):
 sp.run(args.split(),check=True)
def snap(sha):
 call("git checkout --quiet --detach "+sha)
 assert sp.check_output(["git","rev-parse","HEAD"],text=True).strip()==sha
 call("bun install --frozen-lockfile --ignore-scripts")
 call("bun run --cwd packages/bootstrap build")
 call("bun run --cwd packages/sdk-services build")
 dist=Path("packages/sdk-services/dist")
 h={str(p.relative_to(dist)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(dist.rglob("*")) if p.is_file()}
 return h
results=[]
for pr in (1337,1267,1306,1350):
 r=next(r for r in s if r["pr"]==pr)
 a=snap(r["parent"])
 b=snap(r["head"])
 changed=[p for p in sorted(set(a)|set(b)) if a.get(p)!=b.get(p)]
 print("DIFF",pr,len(changed),changed[:15],flush=True)
 results.append({**r,"diff":changed,"before":a,"after":b})
 (here/"recomputed.json").write_text(json.dumps(results,indent=2)+"\n")
os.chdir(here)
with_tmp.cleanup()

"""Time the incremental CI command and independently audit every reused test."""
import hashlib,json,os,re,shutil,subprocess as sp,time,sys
from pathlib import Path
here=Path(__file__).resolve().parent
source=Path(os.environ["GITHUB_WORKSPACE"])
work=Path(os.environ["RUNNER_TEMP"])
fresh=work/"fresh"
root=work/"warm"
results=work/os.environ.get("TRIAL_OUTPUT","results")
results.mkdir(exist_ok=True)
sample=json.loads((here/"sample.json").read_text())
prior={r["pr"]:r for r in json.loads((here/"turbo-inventory.json").read_text())}
control=os.environ.get('CONTROL')=="1"
ids=list(map(int,os.environ.get('ONLY','').split()))
batch=int(sys.argv[1])
indices=[i for n in ids for i,c in enumerate(sample) if c["pr"]==n] if ids else list(range(100)) if batch==-1 else list(range(batch*5,batch*5+5))
def git(path,*args):
    return sp.check_output(["git",*args],cwd=path,text=True).strip()
if not root.exists():
    git(fresh,"clone","--quiet","--no-checkout","--shared",str(fresh),str(root))
    if (source/"target").is_dir():
        sp.run(["cp","-a","--reflink=auto",str(source/"target"),str(root/"target")],check=True)
shutil.copy(fresh/"smithers.bun.json",root)
cli="bun "+str(fresh/"node_modules/@smthrs/bun-workspace/cli.mjs")
def checkout(sha):
    git(root,"checkout","--quiet","--force","--detach",sha)
    assert git(root,"rev-parse","HEAD")==sha
    assert not git(root,"diff","--name-only","HEAD","--")
def run(key,cmd):
    path=work/(results.name+'-'+key+'.txt')
    t=time.monotonic()
    with path.open('wb') as log:
        child=sp.run(["bash","-eo","pipefail","-c",cmd],cwd=root,env=dict(os.environ,GITHUB_WORKSPACE=str(root),BUILD_SETUP_ENABLED="true",NODE_OPTIONS="--max-old-space-size=6144"),stdout=log,stderr=sp.STDOUT,timeout=1500)
    row[key]=round((time.monotonic()-t)*1000)
    text=path.read_text(errors="replace")
    print(row['pr'],key,row[key],child.returncode,flush=True)
    if child.returncode:
        print('\n'.join(l[:300] for l in text.splitlines()[-25:]),flush=True)
        raise RuntimeError(key+' failed')
    return text
install="bun install --frozen-lockfile"
failed=[]
for i in indices:
    c=sample[i]
    ref=prior[c["pr"]]
    assert all(ref[k]==v for k,v in c.items()) and git(root,"rev-parse",c["head"]+"^1")==c["parent"]
    row={**c,"arm":"smithers","index":i,"batch":i//5,"run":os.environ.get("GITHUB_RUN_ID",results.name),"control":control}
    out=results/(str(i)+".json")
    if out.exists():raise RuntimeError("refusing to overwrite "+str(out))
    try:
        checkout(c["parent"])
        run("parentInstall",install)
        for receipt in ("web-success.json","floor.json"):
            (root/".smithers-cache"/receipt).unlink(missing_ok=True)
        run("parentCI",cli+" ci --incremental --base=HEAD")
        checkout(c["head"])
        t=time.monotonic()
        run("syntax",cli+" syntax HEAD^")
        run("headInstall",install)
        (root/".smithers-cache/web-1-1.json").unlink(missing_ok=True)
        log=run("checks",cli+" ci --incremental --base=HEAD^")
        row["reused"]=re.findall(r"^REUSED (packages/web-sdk/tests/[^\n]+)$",log,re.M)
        files=sorted(re.findall(r"^(PASS|SKIP|FAIL) packages/web-sdk/(tests/[^\n]+\.[tj]s)$",log,re.M))
        row.setdefault("reused", [])
        row["executed"]=len(files)
        files=sorted(files+[("PASS",path.removeprefix("packages/web-sdk/")) for path in row["reused"]])
        row["inventory"]=hashlib.sha256(json.dumps(files).encode()).hexdigest()
        row["files"]=len(files)
        row["skips"]=[p for status,p in files if status=="SKIP"]
        row["wall"]=round((time.monotonic()-t)*1000)
        row["ran"]=re.findall(r"^\[smithers\] run ([^\n]+)",log,re.M)
        row["phases"]=re.findall(r"^\[profile\] (.*)",log,re.M)
        row["counts"]={s:sum(map(int,re.findall(r"^\s*(\d+) "+s+r"\s*$",log,re.M))) for s in ("pass","skip","fail")}
        if not control:
            row['counts']=json.loads(re.search(r"^Bun cases (.*)$",log,re.M)[1])
            assert row["counts"]["pass"]>1000 and not row["counts"]["fail"]
        assert all(row[k]==ref[k] for k in ["files","inventory","skips"]), "inventory mismatch"
        row["verified"]=re.findall(r"^\[smithers\] verified (ci#.*)$",log,re.M)
        if "ci#cli" in row["verified"]:
            run("auditCli","bun run smoke:cli-node20")
        if "ci#reference" in row["verified"]:
            run("auditReference","bun run --cwd apps/manage-key-reference-clients typecheck && bun run --cwd apps/manage-key-reference-clients test")
        if row["reused"]:
            audit=run("audit",cli+" test-files --prebuilt --base=HEAD^ --jobs=4")
            audit_files=sorted(re.findall(r"^(PASS|SKIP|FAIL) packages/web-sdk/(tests/[^\n]+\.[tj]s)$",audit,re.M))
            assert audit_files==files and json.loads(re.search(r"^Bun cases (.*)$",audit,re.M)[1])==row["counts"], "audit mismatch"
            row["audited"]=True
        print("RESULT",c['pr'],row["wall"],row["files"],row["counts"],"free GB",shutil.disk_usage(root).free//10**9,flush=True)
    except Exception as e:
        failed.append(c["pr"])
        row["error"]=str(e)
        print("ERROR",row["pr"],e,flush=True)
    out.write_text(json.dumps(row)+"\n")

if failed:sys.exit("Failed PRs "+str(failed))

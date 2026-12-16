"""Read the baseline and PR jobs, in pairs, without rounding minutes."""
import datetime
import json
import subprocess

times = []
for id in [49729381282,49730755350,49729381186,49730755393]:
    data = json.loads(subprocess.check_output(["gh", "api", f"repos/roninjin10/js-sdk/actions/runs/{id}/jobs"]))
    job, = data["jobs"]
    assert job["conclusion"] == "success", (id, job["status"], job["conclusion"])
    def stamp(key):
        return datetime.datetime.fromisoformat(job[key].replace("Z", "+00:00"))
    times.append(int((stamp("completed_at") - stamp("started_at")).total_seconds()))
print(times)
with open("hosted.json", "w") as out:
    print(json.dumps(times),file=out)

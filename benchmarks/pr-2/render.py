"""Generate the two PR charts using the recorded observations."""
import json
from html import escape
from statistics import mean, median

blue, teal, ink, gray, line = "#31589C", "#007968", "#152840", "#50657A", "#E1E8EF"


def start(title, height):
    global svg
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="{height}" viewBox="0 0 900 {height}" font-family="Arial,Helvetica,sans-serif">',
           f'<title>{escape(title)}</title>',
           '<rect width="100%" height="100%" fill="#F8FAFC"/>']
    label(26, 39, title, 23, True)


def label(x, y, value, size=17, bold=False, color=ink, align="start"):
    weight = 700 if bold else 400
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" text-anchor="{align}" fill="{color}">{escape(value)}</text>')


def rect(x, y, width, height, color):
    svg.append(f'<rect x="{x}" y="{y}" width="{width:.2f}" height="{height}" rx="3" fill="{color}"/>')


def finish(path):
    open(path, "w").write("\n".join(svg + ["</svg>"]) + "\n")


def pair(x, y, title, a, b, maximum, fmt, result):
    label(x, y, title, 18, True)
    label(x+397, y, result, 17, True, teal, "end")
    for i, (value, color) in enumerate([(a, blue), (b, teal)]):
        yy = y + 17 + 33*i
        rect(x, yy, 305, 22, line)
        rect(x, yy, value / maximum * 305, 22, color)
        label(x+397, yy+18, fmt(value), 18, True, color, "end")


def legend(first, second):
    for x, caption, color in [(26, first, blue), (462, second, teal)]:
        rect(x, 60, 14, 14, color)
        label(x+23, 73, caption, 17, False, gray)


start("GitHub Actions  /  elapsed time", 238)
legend("Reverted master · Turbo", "PR #2 · Smithers with warm build cache")
clock = lambda s: f"{s // 60}m {s % 60:02d}s"
a,b,c,d = json.load(open('hosted.json'))
pair(26, 115, "Workspace job", a, b, max(a,c), clock, f"{a/b:.1f}× faster")
pair(462, 115, "Web SDK job", c, d, max(a,c), clock, f"{c/d:.1f}× faster")
label(26, 220, "One run per job and revision. Includes setup and cleanup. Jobs ran in parallel.", 16, False, gray)
finish('hosted.svg')

rows = [r for r in json.load(open('replay.json')) if r["failures"]]
before, after = [[r[arm]['first']/1000 for r in rows] for arm in ('baseline','optimistic')]
start("Time to first failure  /  34 failed runs", 310)
legend("Largest files first", "Smithers classifier · two priority slots")
for x, stat, title in [(26, mean, 'Mean'), (462, median, 'Median')]:
    a,b = stat(before), stat(after)
    pair(x, 115, title, a,b,7,lambda v:f"{v:.2f} s", f"{(1-b/a)*100:.1f}% sooner")
counts = [sum(op(a,b) for a,b in zip(before,after)) for op in (float.__gt__,float.__eq__,float.__lt__)]
x = 26
for count, text, color in zip(counts, ["earlier","tied","later"], [teal,gray,"#A34F24"]):
    w = count*847/len(rows)
    rect(x, 211, w-3, 38, color)
    label(x+w/2, 237, f"{count} {text}", 18, True, "white", "middle")
    x += w
differences = [a-b for a,b in zip(before,after)]
label(26, 286, f"Four-worker replay. Biggest gain {max(differences):.2f} s. Biggest delay {-min(differences):.2f} s.", 16, False, gray)
finish('feedback.svg')

import { HistoryIndex, structuralPrior } from "./vendor/classifier.js";

// Priority is a permutation of ONE shard. No score can enroll a file,
// bypass a test, or change a result. Preserve recent failures at the front.
export function schedule(files, { estimate, failed, changed, jobs, order }) {
  if (!["baseline", "optimistic"].includes(order)) throw Error("Expected --order=baseline or optimistic");
  const baseline = [...files].sort((a, b) =>
    Number(failed(b)) - Number(failed(a)) || estimate(b) - estimate(a));
  const normal = { queue: baseline, predictions: [] };
  if (order === "baseline" || !changed?.length || files.length <= jobs) return normal;

  try {
    const index = new HistoryIndex();
    const edits = new Set(changed);
    const change = { files: changed, at: 0 };
    const candidates = baseline.filter(file => !failed(file)).map(target => {
      const features = index.extract(change, {
        target, project: "packages/web-sdk", graphDistance: edits.has(target) ? 0 : -1,
        expectedDurationMs: estimate(target), rule: "test",
      });
      return { target, score: structuralPrior(features).logOdds };
    });
    // Give up to half the first wave to predictions. A known failure
    // already occupies a priority slot. Flat scores keep normal ordering.
    const previous = baseline.filter(failed);
    const slots = Math.max(0, Math.ceil(jobs / 2) - previous.length);
    const floor = Math.min(...candidates.map(item => item.score));
    const predictions = candidates.filter(item => item.score > floor)
      .sort((a, b) => b.score - a.score)
      .slice(0, slots).map(item => item.target);
    const front = new Set([...previous, ...predictions]);
    return { queue: [...front, ...baseline.filter(file => !front.has(file))], predictions };
  } catch {
    return normal;
  }
}

// @bun
// Signals.ts
var DAY_MS = 86400000;
var FEATURE_NAMES = [
  "graph_distance_norm",
  "graph_reachable",
  "same_project",
  "max_dir_prefix_ratio",
  "token_overlap_dice",
  "direct_test_file_match",
  "target_kind_prior",
  "docs_only_change",
  "docs_target_match",
  "config_build_change",
  "test_count_log",
  "changed_files_log",
  "changed_projects_log",
  "changed_lines_log",
  "target_duration_log",
  "dependency_count_log",
  "dependent_count_log",
  "file_target_max_rate",
  "file_target_noisy_or",
  "file_target_ever_failed",
  "file_target_recency",
  "dir_target_max_rate",
  "ext_target_max_rate",
  "project_pair_rate",
  "target_fail_rate_7d",
  "target_fail_rate_14d",
  "target_fail_rate_28d",
  "target_fail_rate_56d",
  "target_fail_rate_decayed",
  "target_fail_streak_log",
  "target_flake_rate_28d",
  "target_novelty",
  "file_churn_14d_log",
  "file_churn_56d_log",
  "direct_input_match",
  "affected_input_ratio",
  "conservative_selection",
  "import_reachable",
  "import_distance_norm",
  "symbol_overlap_ratio",
  "affected_test_files_log",
  "affected_test_file_ratio",
  "exported_signature_change",
  "runtime_body_change",
  "type_only_change",
  "comment_only_change",
  "has_open_import",
  "direct_source_to_test_hit"
];
var FEATURE_COUNT = FEATURE_NAMES.length;
var FI = {
  graphDistanceNorm: 0,
  graphReachable: 1,
  sameProject: 2,
  maxDirPrefixRatio: 3,
  tokenOverlapDice: 4,
  directTestFileMatch: 5,
  targetKindPrior: 6,
  docsOnlyChange: 7,
  docsTargetMatch: 8,
  configBuildChange: 9,
  testCountLog: 10,
  changedFilesLog: 11,
  changedProjectsLog: 12,
  changedLinesLog: 13,
  targetDurationLog: 14,
  dependencyCountLog: 15,
  dependentCountLog: 16,
  fileTargetMaxRate: 17,
  fileTargetNoisyOr: 18,
  fileTargetEverFailed: 19,
  fileTargetRecency: 20,
  dirTargetMaxRate: 21,
  extTargetMaxRate: 22,
  projectPairRate: 23,
  targetFailRate7d: 24,
  targetFailRate14d: 25,
  targetFailRate28d: 26,
  targetFailRate56d: 27,
  targetFailRateDecayed: 28,
  targetFailStreakLog: 29,
  targetFlakeRate28d: 30,
  targetNovelty: 31,
  fileChurn14dLog: 32,
  fileChurn56dLog: 33,
  directInputMatch: 34,
  affectedInputRatio: 35,
  conservativeSelection: 36,
  importReachable: 37,
  importDistanceNorm: 38,
  symbolOverlapRatio: 39,
  affectedTestFilesLog: 40,
  affectedTestFileRatio: 41,
  exportedSignatureChange: 42,
  runtimeBodyChange: 43,
  typeOnlyChange: 44,
  commentOnlyChange: 45,
  hasOpenImport: 46,
  directSourceToTestHit: 47
};
var DOCS_EXT = new Set([".md", ".mdx", ".txt", ".rst", ".adoc", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp"]);
var DOCS_BASENAME = /^(?:readme|license|copying|notice|changelog|authors|contributors|contributing|code_of_conduct)/i;
var CONFIG_FILE_PATTERN = /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|tsconfig(?:\.[^/]+)?\.json|cargo\.toml|cargo\.lock|go\.mod|go\.sum|pyproject\.toml|poetry\.lock|requirements[^/]*\.txt|gemfile(?:\.lock)?|pom\.xml|build\.gradle(?:\.kts)?|makefile|justfile|dockerfile(?:\.[^/]+)?|workspace(?:\.[^/]+)?|package\.(?:ts|vibe)|\.github\/workflows\/.+|[^/]+\.config\.[^/]+)$/i;
var TEST_PATH_PATTERN = /(^|[/._-])(tests?|spec|__tests__)([/._-]|$)/i;
var projectOfLabel = (label) => {
  const path = label.replace(/#.*$/, "").replace(/^\/\//, "").replace(/:[^:]*$/, "");
  return path === "" ? "." : path;
};
var extensionOfPath = (file) => {
  const slash = file.lastIndexOf("/");
  const name = slash === -1 ? file : file.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "(none)";
};
var directoriesOfPath = (file) => {
  const parts = file.split("/").filter((part) => part !== "");
  if (parts.length <= 1)
    return ["."];
  const dirs = new Set;
  dirs.add(parts.slice(0, -1).join("/"));
  if (parts.length >= 3)
    dirs.add(parts.slice(0, -2).join("/"));
  dirs.add(parts.slice(0, Math.min(2, parts.length - 1)).join("/"));
  return [...dirs];
};
var tokenizePath = (value) => {
  const stop = new Set([
    "src",
    "test",
    "tests",
    "spec",
    "index",
    "packages",
    "apps",
    "lib",
    "dist",
    "build",
    "ts",
    "js"
  ]);
  const expanded = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  const parts = expanded.split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !stop.has(token));
  return [...new Set(parts)];
};
var isDocsFile = (file) => {
  const normalized = file.toLowerCase();
  const slash = normalized.lastIndexOf("/");
  const base = slash === -1 ? normalized : normalized.slice(slash + 1);
  if (DOCS_BASENAME.test(base))
    return true;
  return DOCS_EXT.has(extensionOfPath(normalized));
};
var isDocsTarget = (label, rule) => {
  const text = `${label} ${rule ?? ""}`.trim().toLowerCase();
  return /(?:^|[\s:/_-])(docs?|readme|site|words|links?|spell|markdown|splash)(?:$|[\s:/_-])/.test(text);
};
var targetKindPrior = (label, rule) => {
  const text = `${label} ${rule ?? ""}`.trim().toLowerCase();
  if (isDocsTarget(label, rule))
    return 0.2;
  if (/(?:^|[\s:/_-])(bench|benchmark|perf)(?:$|[\s:/_-])/.test(text))
    return 0.25;
  if (/(?:^|[\s:/_-])(fmt|format|dprint|prettier|lint|eslint|cspell)(?:$|[\s:/_-])/.test(text))
    return 0.45;
  if (/(?:^|[\s:/_-])(typecheck|check|tsc|build|compile|lib)(?:$|[\s:/_-])/.test(text))
    return 0.65;
  if (/(?:^|[\s:/_-])(e2e|integration|fuzz|replay)(?:$|[\s:/_-])/.test(text))
    return 0.6;
  if (/(?:^|[\s:/_-])(unit|test|spec)(?:$|[\s:/_-])/.test(text))
    return 0.75;
  return 0.55;
};
var stemOfPath = (file) => {
  const slash = file.lastIndexOf("/");
  const name = (slash === -1 ? file : file.slice(slash + 1)).toLowerCase();
  return name.replace(/(?:\.(?:test|spec))?\.[^.]+$/, "");
};
var commonDirPrefixRatio = (file, project) => {
  if (project === ".")
    return 0.25;
  const fileDirs = file.split("/").slice(0, -1);
  const projDirs = project.split("/").filter((part) => part !== "");
  if (projDirs.length === 0)
    return 0.25;
  let shared = 0;
  const bound = Math.min(fileDirs.length, projDirs.length);
  while (shared < bound && fileDirs[shared] === projDirs[shared])
    shared += 1;
  return shared / projDirs.length;
};
var diceSimilarity = (left, right) => {
  if (left.size === 0 || right.length === 0)
    return 0;
  let overlap = 0;
  for (const token of right)
    if (left.has(token))
      overlap += 1;
  return 2 * overlap / (left.size + right.length);
};

// Features.ts
var MAX_RECENT_PER_TARGET = 512;
var MAX_COMMITS_PER_FILE = 128;
var MAX_PAIR_ENTRIES = 120000;
var DECAY_HALF_LIFE_MS = 7 * DAY_MS;
var COFAIL_HALF_LIFE_MS = 14 * DAY_MS;
var pairKey = (left, right) => `${left}\x00${right}`;
var smoothedRate = (fails, runs, priorRate, priorStrength) => (fails + priorStrength * priorRate) / (runs + priorStrength);
var updatePair = (map, key, failed, at, maxPairEntries, weight = 1) => {
  const existing = map.get(key);
  if (existing !== undefined) {
    existing.runs += weight;
    if (failed) {
      existing.fails += weight;
      if (at > existing.lastFailAt)
        existing.lastFailAt = at;
    }
    return;
  }
  if (map.size >= maxPairEntries)
    return;
  map.set(key, { runs: weight, fails: failed ? weight : 0, lastFailAt: failed ? at : 0 });
};
var projectPrefixesOfPath = (file) => {
  const slash = file.lastIndexOf("/");
  if (slash === -1)
    return ["."];
  const dir = file.slice(0, slash);
  const parts = dir.split("/").filter((part) => part !== "");
  if (parts.length === 0)
    return ["."];
  const stopIdx = parts.findIndex((seg) => seg === "src" || seg === "test" || seg === "tests" || seg === "__tests__");
  const depth = stopIdx > 0 ? stopIdx : Math.min(parts.length, 4);
  const out = new Set;
  out.add(parts.slice(0, depth).join("/"));
  if (depth > 2)
    out.add(parts.slice(0, 2).join("/"));
  return [...out];
};
function describePaths(input) {
  const files = [...input];
  const changeTokens = new Set;
  const changeDirs = new Set;
  const changeExts = new Set;
  const changeProjects = new Set;
  const stems = [];
  for (const file of files) {
    const stem = stemOfPath(file);
    if (stem.length >= 3)
      stems.push(stem);
    for (const token of tokenizePath(file))
      changeTokens.add(token);
    for (const dir of directoriesOfPath(file))
      changeDirs.add(dir);
    changeExts.add(extensionOfPath(file));
    for (const proj of projectPrefixesOfPath(file))
      changeProjects.add(proj);
  }
  const projects = new Map;
  const forProject = (project) => {
    const prior = projects.get(project);
    if (prior !== undefined)
      return prior;
    const result = { sameProject: false, maxDirPrefix: 0, hasTest: false };
    for (const file of files) {
      if (project === "." ? !file.includes("/") : file.startsWith(`${project}/`)) {
        result.sameProject = true;
        if (TEST_PATH_PATTERN.test(file))
          result.hasTest = true;
      }
      result.maxDirPrefix = Math.max(result.maxDirPrefix, commonDirPrefixRatio(file, project));
    }
    projects.set(project, result);
    return result;
  };
  return {
    files,
    changeTokens,
    changeDirs,
    changeExts,
    changeProjects,
    stems,
    forProject,
    allDocs: files.length > 0 && files.every(isDocsFile),
    hasConfig: files.some((file) => CONFIG_FILE_PATTERN.test(file))
  };
}

class HistoryIndex {
  paths;
  totalRuns = 0;
  totalFails = 0;
  totalFlakes = 0;
  lastObservedAt = 0;
  maxRecentPerTarget;
  maxCommitsPerFile;
  maxPairEntries;
  targets = new Map;
  fileTargets = new Map;
  dirTargets = new Map;
  extTargets = new Map;
  projectPairs = new Map;
  fileCommits = new Map;
  seenCommits = new Set;
  constructor(options = {}) {
    this.maxRecentPerTarget = options.maxRecentPerTarget ?? MAX_RECENT_PER_TARGET;
    this.maxCommitsPerFile = options.maxCommitsPerFile ?? MAX_COMMITS_PER_FILE;
    this.maxPairEntries = options.maxPairEntries ?? MAX_PAIR_ENTRIES;
  }
  static fromSummary(summary) {
    const index = new HistoryIndex;
    index.totalRuns = summary.totalRuns;
    index.totalFails = summary.totalFails;
    index.totalFlakes = summary.totalFlakes;
    index.lastObservedAt = summary.lastObservedAt;
    for (const [target, stats] of Object.entries(summary.targets)) {
      index.targets.set(target, { ...stats, recent: [...stats.recent] });
    }
    for (const [key, stats] of Object.entries(summary.fileTargets))
      index.fileTargets.set(key, { ...stats });
    for (const [key, stats] of Object.entries(summary.dirTargets))
      index.dirTargets.set(key, { ...stats });
    for (const [key, stats] of Object.entries(summary.extTargets))
      index.extTargets.set(key, { ...stats });
    for (const [key, stats] of Object.entries(summary.projectPairs))
      index.projectPairs.set(key, { ...stats });
    for (const [file, times] of Object.entries(summary.fileCommits))
      index.fileCommits.set(file, [...times]);
    return index;
  }
  globalFailureRate() {
    return (this.totalFails + 1) / (this.totalRuns + 100);
  }
  expectedDurationMs(target, fallbackMs = 1000) {
    const known = this.targets.get(target);
    return known !== undefined && known.durationEmaMs > 0 ? known.durationEmaMs : fallbackMs;
  }
  schedulingRisk(target, at, probability) {
    const stats = this.targets.get(target);
    if (stats === undefined)
      return probability;
    const confidence = stats.lastAt < at ? Math.pow(0.5, (at - stats.lastAt) / DECAY_HALF_LIFE_MS) * stats.runs / (stats.runs + 10) : 0;
    let mass = 1 + 3 * confidence;
    let failures = probability + 3 * confidence * stats.fails / Math.max(1, stats.runs);
    let seen = 0;
    for (let i = stats.recent.length - 1;i >= 0 && seen < 10; i--) {
      const [completed, status] = stats.recent[i];
      if (completed >= at)
        continue;
      const weight = Math.pow(0.5, (at - completed) / DECAY_HALF_LIFE_MS) * (seen === 0 ? 4 : 1);
      mass += weight;
      if (status === 1)
        failures += weight;
      seen++;
    }
    return failures / mass;
  }
  failedRecently(target, at) {
    const stats = this.targets.get(target);
    return stats !== undefined && stats.fails > 0 && stats.lastFailAt < at && at - stats.lastFailAt <= 56 * DAY_MS;
  }
  priorFailStreak(target) {
    return this.targets.get(target)?.streak ?? 0;
  }
  observe(observation) {
    const { at, commit, durationMs, failed, files, flaky, project, target } = observation;
    this.totalRuns += 1;
    if (failed)
      this.totalFails += 1;
    if (flaky)
      this.totalFlakes += 1;
    if (at > this.lastObservedAt)
      this.lastObservedAt = at;
    const status = failed ? 1 : flaky ? 2 : 0;
    const existing = this.targets.get(target);
    if (existing === undefined) {
      this.targets.set(target, {
        runs: 1,
        fails: failed ? 1 : 0,
        flakes: flaky ? 1 : 0,
        streak: failed ? 1 : 0,
        lastAt: at,
        lastFailAt: failed ? at : 0,
        decayedRuns: 1,
        decayedFails: failed ? 1 : 0,
        durationEmaMs: durationMs > 0 ? durationMs : 1000,
        recent: [[at, status]]
      });
    } else {
      const delta = Math.max(0, at - existing.lastAt);
      const decay = Math.pow(0.5, delta / DECAY_HALF_LIFE_MS);
      existing.decayedRuns = existing.decayedRuns * decay + 1;
      existing.decayedFails = existing.decayedFails * decay + (failed ? 1 : 0);
      existing.runs += 1;
      if (failed) {
        existing.fails += 1;
        existing.streak += 1;
        if (at > existing.lastFailAt)
          existing.lastFailAt = at;
      } else {
        existing.streak = 0;
      }
      if (flaky)
        existing.flakes += 1;
      if (at > existing.lastAt)
        existing.lastAt = at;
      if (durationMs > 0)
        existing.durationEmaMs = existing.durationEmaMs * 0.75 + durationMs * 0.25;
      existing.recent.push([at, status]);
      if (existing.recent.length > this.maxRecentPerTarget)
        existing.recent.shift();
    }
    const dirs = new Set;
    const exts = new Set;
    const projects = new Set;
    const boundedFiles = files.slice(0, 64);
    const fileCredit = 1 / Math.sqrt(Math.max(1, boundedFiles.length));
    for (const file of boundedFiles) {
      updatePair(this.fileTargets, pairKey(file, target), failed, at, this.maxPairEntries, fileCredit);
      for (const dir of directoriesOfPath(file))
        dirs.add(dir);
      exts.add(extensionOfPath(file));
      for (const proj of projectPrefixesOfPath(file))
        projects.add(proj);
    }
    for (const dir of dirs) {
      updatePair(this.dirTargets, pairKey(dir, target), failed, at, this.maxPairEntries, fileCredit);
    }
    for (const ext of exts)
      updatePair(this.extTargets, pairKey(ext, target), failed, at, this.maxPairEntries);
    for (const changedProject of projects) {
      updatePair(this.projectPairs, pairKey(changedProject, project), failed, at, this.maxPairEntries);
    }
    if (!this.seenCommits.has(commit)) {
      this.seenCommits.add(commit);
      for (const file of boundedFiles) {
        let history = this.fileCommits.get(file);
        if (history === undefined) {
          history = [at];
          this.fileCommits.set(file, history);
        } else {
          history.push(at);
          if (history.length > this.maxCommitsPerFile)
            history.shift();
        }
      }
    }
  }
  extract(change, candidate) {
    const out = new Float64Array(FEATURE_COUNT);
    const files = change.files;
    const project = candidate.project || projectOfLabel(candidate.target);
    const baseRate = this.globalFailureRate();
    const prior = this.paths;
    const paths = prior !== undefined && prior.files.length === files.length && files.every((file, i) => file === prior.files[i]) ? prior : describePaths(files);
    this.paths = paths;
    const { changeTokens, changeDirs, changeExts, changeProjects, allDocs, hasConfig, stems } = paths;
    const { sameProject, maxDirPrefix, hasTest } = paths.forProject(project);
    const label = candidate.target.toLowerCase();
    const directTestMatch = hasTest || stems.some((stem) => label.includes(stem));
    const targetTokens = tokenizePath(`${project} ${candidate.target}`);
    const distance = candidate.graphDistance;
    const durationMs = candidate.expectedDurationMs ?? this.expectedDurationMs(candidate.target, 1000);
    out[FI.graphDistanceNorm] = distance < 0 ? 1 : distance / (1 + distance);
    out[FI.graphReachable] = distance >= 0 ? 1 : 0;
    out[FI.sameProject] = sameProject ? 1 : 0;
    out[FI.maxDirPrefixRatio] = maxDirPrefix;
    out[FI.tokenOverlapDice] = diceSimilarity(changeTokens, targetTokens);
    out[FI.directTestFileMatch] = directTestMatch ? 1 : 0;
    out[FI.targetKindPrior] = targetKindPrior(candidate.target, candidate.rule);
    out[FI.docsOnlyChange] = allDocs ? 1 : 0;
    out[FI.docsTargetMatch] = allDocs && isDocsTarget(candidate.target, candidate.rule) ? 1 : 0;
    out[FI.configBuildChange] = hasConfig ? 1 : 0;
    out[FI.testCountLog] = Math.log1p(candidate.testCount ?? 0);
    out[FI.changedFilesLog] = Math.log1p(files.length);
    out[FI.changedProjectsLog] = Math.log1p(changeProjects.size);
    out[FI.changedLinesLog] = Math.log1p(change.changedLines ?? 0);
    out[FI.targetDurationLog] = Math.log1p(durationMs / 1000);
    out[FI.dependencyCountLog] = Math.log1p(candidate.dependencyCount ?? 0);
    out[FI.dependentCountLog] = Math.log1p(candidate.dependentCount ?? 0);
    const impact = candidate.impact;
    if (impact !== undefined) {
      out[FI.directInputMatch] = impact.directInputMatch ? 1 : 0;
      out[FI.affectedInputRatio] = impact.affectedInputRatio;
      out[FI.conservativeSelection] = impact.conservativeSelection ? 1 : 0;
      out[FI.importReachable] = impact.importReachable ? 1 : 0;
      out[FI.importDistanceNorm] = impact.importDistance < 0 ? 1 : impact.importDistance / (1 + impact.importDistance);
      out[FI.symbolOverlapRatio] = impact.symbolOverlapRatio;
      out[FI.affectedTestFilesLog] = Math.log1p(impact.affectedTestFiles);
      out[FI.affectedTestFileRatio] = impact.affectedTestFileRatio;
      out[FI.exportedSignatureChange] = impact.exportedSignatureChange ? 1 : 0;
      out[FI.runtimeBodyChange] = impact.runtimeBodyChange ? 1 : 0;
      out[FI.typeOnlyChange] = impact.typeOnlyChange ? 1 : 0;
      out[FI.commentOnlyChange] = impact.commentOnlyChange ? 1 : 0;
      out[FI.hasOpenImport] = impact.hasOpenImport ? 1 : 0;
      out[FI.directSourceToTestHit] = impact.importDistance === 0 || impact.importDistance === 1 || directTestMatch && sameProject ? 1 : 0;
    } else {
      out[FI.importDistanceNorm] = 1;
      out[FI.directSourceToTestHit] = directTestMatch && sameProject ? 1 : 0;
    }
    let maxFileRate = 0;
    let noisyOrMiss = 1;
    let everFailed = 0;
    let maxRecency = 0;
    let maxChurn14 = 0;
    let maxChurn56 = 0;
    for (const file of files.slice(0, 64)) {
      const pair = this.fileTargets.get(pairKey(file, candidate.target));
      if (pair !== undefined && pair.runs > 0) {
        const rate = smoothedRate(pair.fails, pair.runs, baseRate, 2);
        if (rate > maxFileRate)
          maxFileRate = rate;
        noisyOrMiss *= 1 - Math.min(0.999, rate);
        if (pair.fails > 0) {
          everFailed = 1;
          const recency = Math.exp(-Math.max(0, change.at - pair.lastFailAt) / COFAIL_HALF_LIFE_MS);
          if (recency > maxRecency)
            maxRecency = recency;
        }
      }
      const commits = this.fileCommits.get(file);
      if (commits !== undefined) {
        let c14 = 0;
        let c56 = 0;
        for (let i = commits.length - 1;i >= 0; i--) {
          const ts = commits[i];
          if (ts >= change.at)
            continue;
          const age = change.at - ts;
          if (age > 56 * DAY_MS)
            continue;
          c56 += 1;
          if (age <= 14 * DAY_MS)
            c14 += 1;
        }
        if (c14 > maxChurn14)
          maxChurn14 = c14;
        if (c56 > maxChurn56)
          maxChurn56 = c56;
      }
    }
    let maxDirRate = 0;
    for (const dir of changeDirs) {
      const pair = this.dirTargets.get(pairKey(dir, candidate.target));
      if (pair !== undefined && pair.runs > 0) {
        const rate = smoothedRate(pair.fails, pair.runs, baseRate, 3);
        if (rate > maxDirRate)
          maxDirRate = rate;
      }
    }
    let maxExtRate = 0;
    for (const ext of changeExts) {
      const pair = this.extTargets.get(pairKey(ext, candidate.target));
      if (pair !== undefined && pair.runs > 0) {
        const rate = smoothedRate(pair.fails, pair.runs, baseRate, 5);
        if (rate > maxExtRate)
          maxExtRate = rate;
      }
    }
    let maxProjectRate = 0;
    for (const changedProject of changeProjects) {
      const pair = this.projectPairs.get(pairKey(changedProject, project));
      if (pair !== undefined && pair.runs > 0) {
        const rate = smoothedRate(pair.fails, pair.runs, baseRate, 4);
        if (rate > maxProjectRate)
          maxProjectRate = rate;
      }
    }
    out[FI.fileTargetMaxRate] = maxFileRate;
    out[FI.fileTargetNoisyOr] = Math.max(0, Math.min(1, 1 - noisyOrMiss));
    out[FI.fileTargetEverFailed] = everFailed;
    out[FI.fileTargetRecency] = maxRecency;
    out[FI.dirTargetMaxRate] = maxDirRate;
    out[FI.extTargetMaxRate] = maxExtRate;
    out[FI.projectPairRate] = maxProjectRate;
    out[FI.fileChurn14dLog] = Math.log1p(maxChurn14);
    out[FI.fileChurn56dLog] = Math.log1p(maxChurn56);
    const stats = this.targets.get(candidate.target);
    if (stats === undefined) {
      out[FI.targetNovelty] = 1;
      return out;
    }
    let c7 = 0, f7 = 0;
    let c14 = 0, f14 = 0;
    let c28 = 0, f28 = 0, fl28 = 0;
    let c56 = 0, f56 = 0;
    for (let i = stats.recent.length - 1;i >= 0; i--) {
      const [ts, status] = stats.recent[i];
      if (ts >= change.at)
        continue;
      const age = change.at - ts;
      if (age > 56 * DAY_MS)
        continue;
      const isFail = status === 1 ? 1 : 0;
      const isFlake = status === 2 ? 1 : 0;
      c56 += 1;
      f56 += isFail;
      if (age <= 28 * DAY_MS) {
        c28 += 1;
        f28 += isFail;
        fl28 += isFlake;
        if (age <= 14 * DAY_MS) {
          c14 += 1;
          f14 += isFail;
          if (age <= 7 * DAY_MS) {
            c7 += 1;
            f7 += isFail;
          }
        }
      }
    }
    const decay = Math.pow(0.5, Math.max(0, change.at - stats.lastAt) / DECAY_HALF_LIFE_MS);
    out[FI.targetFailRate7d] = c7 === 0 ? 0 : f7 / c7;
    out[FI.targetFailRate14d] = c14 === 0 ? 0 : f14 / c14;
    out[FI.targetFailRate28d] = c28 === 0 ? 0 : f28 / c28;
    out[FI.targetFailRate56d] = c56 === 0 ? 0 : f56 / c56;
    out[FI.targetFailRateDecayed] = smoothedRate(stats.decayedFails * decay, stats.decayedRuns * decay, baseRate, 2);
    out[FI.targetFailStreakLog] = Math.log1p(stats.streak);
    out[FI.targetFlakeRate28d] = c28 === 0 ? 0 : fl28 / c28;
    out[FI.targetNovelty] = 1 / (1 + stats.runs);
    return out;
  }
  toSummary(maxPairs = 25000) {
    const prune = (map, limit) => {
      const ordered = [...map.entries()].filter(([, value]) => value.fails > 0 || value.runs >= 1).sort(([aKey, a], [bKey, b]) => b.fails - a.fails || b.runs - a.runs || (aKey < bKey ? -1 : 1)).slice(0, limit);
      return Object.fromEntries(ordered.map(([key, value]) => [key, { ...value }]));
    };
    return {
      totalRuns: this.totalRuns,
      totalFails: this.totalFails,
      totalFlakes: this.totalFlakes,
      lastObservedAt: this.lastObservedAt,
      targets: Object.fromEntries([...this.targets.entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([key, value]) => [key, { ...value, recent: value.recent.slice(-256) }])),
      fileTargets: prune(this.fileTargets, maxPairs),
      dirTargets: prune(this.dirTargets, Math.floor(maxPairs / 2)),
      extTargets: prune(this.extTargets, Math.floor(maxPairs / 4)),
      projectPairs: prune(this.projectPairs, Math.floor(maxPairs / 4)),
      fileCommits: Object.fromEntries([...this.fileCommits.entries()].sort(([a], [b]) => a < b ? -1 : 1).slice(0, 1e4).map(([file, times]) => [file, times.slice(-64)]))
    };
  }
}
// Prior.ts
var structuralPrior = (features) => {
  const contributions = new Float64Array(FEATURE_COUNT);
  let margin = -3.4;
  const add = (index, delta) => {
    contributions[index] = contributions[index] + delta;
    margin += delta;
  };
  const reachable = features[FI.graphReachable] ?? 0;
  const distNorm = features[FI.graphDistanceNorm] ?? 1;
  const sameProject = features[FI.sameProject] ?? 0;
  const dirPrefix = features[FI.maxDirPrefixRatio] ?? 0;
  const tokenDice = features[FI.tokenOverlapDice] ?? 0;
  const directTest = features[FI.directTestFileMatch] ?? 0;
  const kindPrior = features[FI.targetKindPrior] ?? 0.55;
  const docsOnly = features[FI.docsOnlyChange] ?? 0;
  const docsMatch = features[FI.docsTargetMatch] ?? 0;
  const configChange = features[FI.configBuildChange] ?? 0;
  if (docsOnly > 0.5 && configChange < 0.5) {
    if (docsMatch > 0.5)
      add(FI.docsTargetMatch, 3);
    else
      add(FI.docsOnlyChange, -4.2);
  }
  if (configChange > 0.5)
    add(FI.configBuildChange, 2.3);
  if (directTest > 0.5)
    add(FI.directTestFileMatch, 2.4);
  if (sameProject > 0.5)
    add(FI.sameProject, 1.8);
  if (reachable > 0.5) {
    add(FI.graphDistanceNorm, 1.5 * (1 - distNorm));
  } else if (sameProject < 0.5 && dirPrefix < 0.05 && tokenDice < 0.05 && configChange < 0.5) {
    add(FI.graphReachable, -2.1);
  }
  if (dirPrefix > 0)
    add(FI.maxDirPrefixRatio, 1.2 * dirPrefix);
  if (tokenDice > 0)
    add(FI.tokenOverlapDice, 1.4 * tokenDice);
  add(FI.targetKindPrior, (kindPrior - 0.5) * 0.8);
  const directInput = features[FI.directInputMatch] ?? 0;
  const affectedInputRatio = features[FI.affectedInputRatio] ?? 0;
  const conservativeSel = features[FI.conservativeSelection] ?? 0;
  const importReachable = features[FI.importReachable] ?? 0;
  const importDistNorm = features[FI.importDistanceNorm] ?? 1;
  const symbolOverlap = features[FI.symbolOverlapRatio] ?? 0;
  const affectedTestRatio = features[FI.affectedTestFileRatio] ?? 0;
  const exportSigChange = features[FI.exportedSignatureChange] ?? 0;
  const runtimeBody = features[FI.runtimeBodyChange] ?? 0;
  const typeOnly = features[FI.typeOnlyChange] ?? 0;
  const commentOnly = features[FI.commentOnlyChange] ?? 0;
  const openImport = features[FI.hasOpenImport] ?? 0;
  const directSrcToTest = features[FI.directSourceToTestHit] ?? 0;
  if (directInput > 0.5)
    add(FI.directInputMatch, 1.5);
  if (affectedInputRatio > 0)
    add(FI.affectedInputRatio, 0.9 * affectedInputRatio);
  if (importReachable > 0.5) {
    add(FI.importReachable, 1.1);
    add(FI.importDistanceNorm, 2.2 * (1 - importDistNorm));
  }
  if (directSrcToTest > 0.5)
    add(FI.directSourceToTestHit, 1.8);
  if (symbolOverlap > 0)
    add(FI.symbolOverlapRatio, 2.2 * symbolOverlap);
  if (affectedTestRatio > 0)
    add(FI.affectedTestFileRatio, 0.9 * affectedTestRatio);
  if (exportSigChange > 0.5)
    add(FI.exportedSignatureChange, 1.5);
  if (runtimeBody > 0.5)
    add(FI.runtimeBodyChange, 0.8);
  if (openImport > 0.5)
    add(FI.hasOpenImport, 0.4);
  if (commentOnly > 0.5 && configChange < 0.5) {
    if (kindPrior > 0.45)
      add(FI.commentOnlyChange, -3.6);
  }
  if (typeOnly > 0.5) {
    if (kindPrior >= 0.45 && kindPrior <= 0.65)
      add(FI.typeOnlyChange, 1.1);
    else
      add(FI.typeOnlyChange, -1.2);
  }
  if (conservativeSel > 0.5 && importReachable < 0.5 && directInput < 0.5) {
    add(FI.conservativeSelection, -1.7);
  }
  const fileMax = features[FI.fileTargetMaxRate] ?? 0;
  const fileNoisyOr = features[FI.fileTargetNoisyOr] ?? 0;
  const fileEver = features[FI.fileTargetEverFailed] ?? 0;
  const fileRecency = features[FI.fileTargetRecency] ?? 0;
  const dirMax = features[FI.dirTargetMaxRate] ?? 0;
  const extMax = features[FI.extTargetMaxRate] ?? 0;
  const projPair = features[FI.projectPairRate] ?? 0;
  const fail7 = features[FI.targetFailRate7d] ?? 0;
  const failDecayed = features[FI.targetFailRateDecayed] ?? 0;
  const streak = features[FI.targetFailStreakLog] ?? 0;
  const flake28 = features[FI.targetFlakeRate28d] ?? 0;
  const novelty = features[FI.targetNovelty] ?? 0;
  if (fileMax > 0)
    add(FI.fileTargetMaxRate, 3.4 * fileMax);
  if (fileNoisyOr > 0)
    add(FI.fileTargetNoisyOr, 1.6 * fileNoisyOr);
  if (fileEver > 0.5)
    add(FI.fileTargetEverFailed, 1.1);
  if (fileRecency > 0)
    add(FI.fileTargetRecency, 1.3 * fileRecency);
  if (dirMax > 0)
    add(FI.dirTargetMaxRate, 2 * dirMax);
  if (extMax > 0)
    add(FI.extTargetMaxRate, 1 * extMax);
  if (projPair > 0)
    add(FI.projectPairRate, 1.4 * projPair);
  if (fail7 > 0)
    add(FI.targetFailRate7d, 1.8 * fail7);
  if (failDecayed > 0)
    add(FI.targetFailRateDecayed, 2.2 * failDecayed);
  if (streak > 0)
    add(FI.targetFailStreakLog, 0.9 * streak);
  if (flake28 > 0.2 && fail7 < 0.05)
    add(FI.targetFlakeRate28d, -0.5 * flake28);
  if (novelty > 0.5)
    add(FI.targetNovelty, 0.6 * novelty);
  return { logOdds: margin, contributions };
};
export {
  HistoryIndex,
  structuralPrior
};

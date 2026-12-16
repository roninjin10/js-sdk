import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

export function lintRoot(manifest) {
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    const names = Object.keys(manifest[field] ?? {});
    if (names.length) throw Error("Declare runtime dependencies in the workspace that imports them: " + names.join(", "));
  }
}

// Replica's standalone browser files must work without a bundler or import map.
// Parse emitted JS, since imports can be introduced by a transitive dependency.
export function lintReplica(dist = "packages/replica/dist") {
  const parser = new Bun.Transpiler({ loader: "js" });
  const visited = new Set();
  function visit(path) {
    if (visited.has(path)) return;
    if (!path.startsWith(resolve(dist) + sep)) throw Error("Import outside replica dist: " + path);
    visited.add(path);
    for (const spec of parser.scanImports(readFileSync(path, "utf8"))) {
      if (!spec.path.startsWith("./") && !spec.path.startsWith("../")) {
        throw Error(path + ": standalone bundle imports " + spec.path + ". Bundle this dependency in tsup.config.ts.");
      }
      visit(resolve(path, "..", spec.path));
    }
  }
  for (const name of ["browser", "replica.worker", "kv-storage.worker"]) visit(resolve(dist, name + ".js"));
}

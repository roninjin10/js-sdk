// Preloaded by packages/cli/bunfig.toml into every `bun test` started from this package. Runs started from the
// repository root get their home from .github/scripts/run-private-tests.sh instead; this file makes a run started here
// just as private.
//
// - Without a private HOME and TC_HOME already in place, the run gets its own disposable home, removed when it exits,
//   so no test reads or writes the account's ~/.tinycloud, its node files or its service units.
// - The user service manager is out of reach: `systemctl --user` finds no session bus, so no test can stop, start or
//   replace the account's running node service.
// - The shared test bootstrap then refuses the real home, and arms the production origin guard, before any test loads.
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertPrivateTestEnvironment } from "../../operations/test-support/private-home.mjs";

function hasPrivateHome() {
  try {
    assertPrivateTestEnvironment();
    return true;
  } catch {
    return false;
  }
}

if (!hasPrivateHome()) {
  const home = mkdtempSync(join(tmpdir(), "tinycloud-cli-tests-"));
  process.env.HOME = home;
  process.env.TC_HOME = home;
  process.env.USERPROFILE = home;
  // Runs once, after the last test file of the run.
  afterAll(() => rmSync(home, { recursive: true, force: true }));
}

const home = process.env.HOME;
for (const [name, dir] of [
  ["XDG_CONFIG_HOME", ".config"],
  ["XDG_DATA_HOME", ".local/share"],
  ["XDG_STATE_HOME", ".local/state"],
  ["XDG_CACHE_HOME", ".cache"],
]) {
  process.env[name] = join(home, dir);
}
const runtimeDir = join(home, ".run");
mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
process.env.XDG_RUNTIME_DIR = runtimeDir;
delete process.env.DBUS_SESSION_BUS_ADDRESS;

await import("../../operations/test-support/test-bootstrap.mjs");

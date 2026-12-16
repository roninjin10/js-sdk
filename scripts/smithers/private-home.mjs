// Bun runs preloads in each new test realm, before the file's imports.
import { mkdtempSync } from "node:fs";
const home = mkdtempSync(process.env.SMITHERS_TEST_ROOT + "/file-");
process.env.HOME = process.env.TC_HOME = process.env.USERPROFILE = home;

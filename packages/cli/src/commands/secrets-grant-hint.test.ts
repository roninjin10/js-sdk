import { describe, expect, test } from "bun:test";
import { scopedSecretGrantHint } from "./secrets.js";

describe("scopedSecretGrantHint (TC-4707)", () => {
  test("names the manifest secrets block with scope and auth request --secrets-only", () => {
    const hint = scopedSecretGrantHint("agent", { name: "API_KEY", scope: "team", action: "get" });
    expect(hint).toContain('{"secrets":{"API_KEY":{"scope":"team","actions":["get"]}}}');
    expect(hint).toContain("--profile agent auth request --grant --manifest <manifest.json> --secrets-only");
    expect(hint).not.toContain("auth login");
  });

  test("omits scope for global secrets and uses <NAME> placeholder when unnamed", () => {
    const globalHint = scopedSecretGrantHint("agent", { name: "OPENAI_API_KEY", action: "get" });
    expect(globalHint).toContain('{"secrets":{"OPENAI_API_KEY":{"actions":["get"]}}}');
    expect(globalHint).toContain("auth request --grant --manifest <manifest.json> --secrets-only");

    const listHint = scopedSecretGrantHint("agent", { action: "list" });
    expect(listHint).toContain('{"secrets":{"<NAME>":{"actions":["list"]}}}');
  });
});

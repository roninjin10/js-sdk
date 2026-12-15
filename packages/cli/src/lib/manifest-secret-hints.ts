import { readFile } from "node:fs/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import {
  ENCRYPTION_PERMISSION_SERVICE,
  expandActionShortNames,
} from "../../../sdk-core/src/manifest.js";
import { ExitCode } from "../config/constants.js";
import { fileExists } from "../config/storage.js";
import { CLIError } from "../output/errors.js";
import { SHARE_PUBLISHING_MANIFEST, SHARE_PUBLISHING_MANIFEST_REF } from "../share/publishing-manifest.js";
import { isSecretsKeyResource } from "./raw-encryption.js";

const DEFAULT_NETWORK_ROOT_RE = /^urn:tinycloud:encryption:did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}:default$/;

function normalizeServiceName(service: string): string {
  if (!service) return "";
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}

export function isSecretsSpace(space: unknown): boolean {
  return typeof space === "string" && (space === "secrets" || space.endsWith(":secrets"));
}

export function parseVaultSecretPath(rawPath: string): { isVaultSecrets: boolean; name?: string; scope?: string } {
  const normalized = rawPath.startsWith("/") ? rawPath.slice(1) : rawPath;
  if (normalized === "vault/secrets") return { isVaultSecrets: true };
  if (!normalized.startsWith("vault/secrets/")) return { isVaultSecrets: false };
  const rest = normalized.slice("vault/secrets/".length);
  if (rest.length === 0 || rest.endsWith("/")) return { isVaultSecrets: true };
  if (rest.startsWith("scoped/")) {
    const parts = rest.slice("scoped/".length).split("/");
    if (parts.length === 2 && parts[0]!.length > 0 && parts[1]!.length > 0) {
      return { isVaultSecrets: true, scope: parts[0], name: parts[1] };
    }
    return { isVaultSecrets: true };
  }
  if (!rest.includes("/")) return { isVaultSecrets: true, name: rest };
  return { isVaultSecrets: true };
}

function shortSecretActions(actions: readonly string[] | undefined): string[] {
  if (!actions || actions.length === 0) return ["get"];
  const mapped: string[] = [];
  for (const action of actions) {
    const normalized = action.startsWith("tinycloud.kv/") ? action.slice("tinycloud.kv/".length) : action;
    const short = normalized === "read" ? "get" : normalized === "write" ? "put" : normalized === "delete" ? "del" : normalized;
    if ((short === "get" || short === "put" || short === "del" || short === "list" || short === "metadata") && !mapped.includes(short)) {
      mapped.push(short);
    }
  }
  return mapped.length > 0 ? mapped : ["get"];
}

export function secretsShorthandSnippet(parsed: { name?: string; scope?: string }, actions?: readonly string[]): string {
  const secretName = parsed.name ?? "<NAME>";
  const spec: Record<string, unknown> = {
    ...(parsed.scope ? { scope: parsed.scope } : {}),
    actions: shortSecretActions(actions),
  };
  return JSON.stringify({ secrets: { [secretName]: spec } });
}

export function prefixedVaultSecretsError(path: string, effectivePrefix: string, actions?: readonly string[]): CLIError {
  const parsed = parseVaultSecretPath(path);
  const example = secretsShorthandSnippet(parsed, actions);
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest permission path ${JSON.stringify(path)} in the secrets space would be prefixed with ${JSON.stringify(`${effectivePrefix}/`)}, which cannot match any secret. ` +
      `Declare the secret in the manifest "secrets" block instead (${example}) and request it with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\` ` +
      `(which asks for that secret's own key), or set "skipPrefix": true on the entry if you need an explicit KV permission.`,
    ExitCode.USAGE_ERROR,
  );
}

async function readManifestText(source: string): Promise<string> {
  if (source === SHARE_PUBLISHING_MANIFEST_REF) {
    return JSON.stringify(SHARE_PUBLISHING_MANIFEST);
  }
  if (source.startsWith("base64:")) {
    return Buffer.from(source.slice("base64:".length), "base64").toString("utf8");
  }
  if (await fileExists(source)) {
    return readFile(source, "utf8");
  }
  const decoded = Buffer.from(source, "base64").toString("utf8");
  JSON.parse(decoded);
  return decoded;
}

/**
 * Advisory notice when a manifest's explicit `permissions` request decrypt on the whole default network next to a
 * named-secret read without using the `secrets` shorthand (which asks for that secret's own key instead).
 */
export async function manifestBroadSecretDecryptNotice(source: string): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(await readManifestText(source)) as Record<string, unknown>;
    return broadSecretDecryptNoticeFromManifest(manifest);
  } catch {
    return undefined;
  }
}

export function broadSecretDecryptNoticeFromManifest(manifest: Record<string, unknown>): string | undefined {
  if (!Array.isArray(manifest.permissions)) return undefined;
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  let hasBroadDefaultDecrypt = false;
  let hasExactSecretKeyDecrypt = false;
  let namedSecretRead: { name: string; scope?: string } | undefined;

  for (const raw of manifest.permissions) {
    if (raw === null || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const service = normalizeServiceName(String(entry.service ?? ""));
    if (!service) continue;
    const path = String(entry.path ?? "");
    const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
    const actions = expandActionShortNames(service, rawActions);

    if (service === ENCRYPTION_PERMISSION_SERVICE && actions.some((action) => action.endsWith("/decrypt"))) {
      const entrySpace = typeof entry.space === "string" ? entry.space : manifestSpace;
      if (DEFAULT_NETWORK_ROOT_RE.test(path) || (path === "" && entrySpace === "default")) {
        hasBroadDefaultDecrypt = true;
      } else if (isSecretsKeyResource(path)) {
        hasExactSecretKeyDecrypt = true;
      }
      continue;
    }

    if (service === "tinycloud.kv" || service === "tinycloud.vault") {
      const entrySpace = typeof entry.space === "string" ? entry.space : manifestSpace;
      const reads = rawActions.some((action) => action === "read" || action === "get" || action === "tinycloud.kv/get");
      if (isSecretsSpace(entrySpace) && reads && namedSecretRead === undefined) {
        const parsed = parseVaultSecretPath(path);
        if (parsed.name !== undefined) {
          namedSecretRead = { name: parsed.name, ...(parsed.scope === undefined ? {} : { scope: parsed.scope }) };
        }
      }
    }
  }

  if (!hasBroadDefaultDecrypt || hasExactSecretKeyDecrypt || namedSecretRead === undefined) {
    return undefined;
  }
  const example = secretsShorthandSnippet(namedSecretRead, ["get"]);
  return (
    `This manifest asks for decrypt on the entire default encryption network alongside a named secret read. ` +
    `Use the manifest "secrets" block (${example}) with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\` ` +
    `so the owner approves decrypt on that secret's own key instead.`
  );
}

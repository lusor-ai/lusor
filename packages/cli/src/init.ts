import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseToml } from "smol-toml";
import {
  ALL_CLIENTS,
  CLIENT_METADATA,
  LUSOR_API_KEY_ENV,
  clientConfigPath,
  detectClientsWithConfigFiles,
  detectInstalledClients,
  isPlainObject,
  normalizeClientId,
  resolveMcpUrl,
  type ClientId,
  type InitAuthMode,
  type InitScope,
} from "./mcp-clients.js";

export const INIT_USAGE = `lusor init: configure Lusor MCP in Claude Code, Cursor, Codex, and Pi.

Usage:
  lusor init [--all] [--client <list>] [--auth <oauth|api-key>] [--scope <user|project>] [--dry-run]
  lusor init --remove [--all] [--client <list>] [--scope <user|project>] [--dry-run]

Options:
  --all                    Configure all supported clients (claude-code, cursor, codex, pi)
  --client <list>          Comma-separated client list (repeatable): claude-code (alias: claude), cursor, codex, pi
  --auth <oauth|api-key>   Authentication mode (default: oauth). api-key writes env var references only, never raw keys
  --scope <user|project>   Target user-level or current-project config files (default: user)
  --remove                 Remove the Lusor MCP server entry from selected client configs
  --dry-run                Preview changes without writing files
  -h, --help               Show this help text

Without --all or --client, lusor init auto-detects installed clients on PATH or in your home directory.
With --remove, auto-detect also includes clients that already have a config file at the selected scope.
--remove cannot be combined with --auth.

Exit codes:
  0  All selected clients configured or unchanged (or none detected during auto-detect)
     With --remove: all selected clients removed, already absent, or none detected
  1  One or more config files could not be updated
  2  Invalid arguments
`;

export type InitStatus =
  | "created"
  | "updated"
  | "unchanged"
  | "would_create"
  | "would_update"
  | "error";

export interface InitClientResult {
  readonly client: ClientId;
  readonly path: string;
  readonly status: InitStatus;
  readonly auth: InitAuthMode;
  readonly detail: string;
  readonly error?: string;
}

export interface InitReport {
  readonly ok: boolean;
  readonly dryRun: boolean;
  readonly auth: InitAuthMode;
  readonly scope: InitScope;
  readonly mcpUrl: string;
  readonly detected: readonly ClientId[];
  readonly configured: readonly ClientId[];
  readonly results: readonly InitClientResult[];
  readonly nextSteps: readonly string[];
}

export type InitRemoveStatus = "removed" | "would_remove" | "not_configured" | "error";

export interface InitRemoveClientResult {
  readonly client: ClientId;
  readonly path: string;
  readonly status: InitRemoveStatus;
  readonly detail: string;
  readonly error?: string;
}

export interface InitRemoveReport {
  readonly ok: boolean;
  readonly action: "remove";
  readonly dryRun: boolean;
  readonly scope: InitScope;
  readonly detected: readonly ClientId[];
  readonly removed: readonly ClientId[];
  readonly results: readonly InitRemoveClientResult[];
}

export interface InitOptions {
  readonly all?: boolean;
  readonly clients?: readonly ClientId[];
  readonly auth?: InitAuthMode;
  readonly scope?: InitScope;
  readonly dryRun?: boolean;
  readonly homeDir?: string;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}

export interface InitRemoveOptions {
  readonly all?: boolean;
  readonly clients?: readonly ClientId[];
  readonly scope?: InitScope;
  readonly dryRun?: boolean;
  readonly homeDir?: string;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}

export class InitRefusal extends Error {
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
  }
}

const INIT_FLAGS = {
  all: { type: "boolean" },
  client: { type: "string", multiple: true },
  auth: { type: "string" },
  scope: { type: "string" },
  remove: { type: "boolean" },
  "dry-run": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left instanceof Date && right instanceof Date) {
    return Object.is(left.getTime(), right.getTime());
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
}

type TargetPathKind =
  | { readonly kind: "missing" }
  | { readonly kind: "symlink" }
  | { readonly kind: "file" }
  | { readonly kind: "other"; readonly error: string };

const SYMLINK_REFUSAL_ERROR = "Refusing to overwrite symbolic link; edit the target file directly";

function inspectTargetPath(filePath: string): TargetPathKind {
  try {
    const stats = lstatSync(filePath);
    if (stats.isSymbolicLink()) return { kind: "symlink" };
    if (stats.isFile()) return { kind: "file" };
    return { kind: "other", error: "Target path is not a regular file" };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { kind: "missing" };
    }
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
    return { kind: "other", error: code ? `Could not inspect target path (${code})` : "Could not inspect target path" };
  }
}

function writeFileAtomic(filePath: string, content: string, existed: boolean): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  let mode: number | undefined;
  if (existed) {
    const stats = lstatSync(filePath);
    if (stats.isSymbolicLink()) {
      throw new Error(SYMLINK_REFUSAL_ERROR);
    }
    try {
      mode = statSync(filePath).mode & 0o777;
    } catch {
      mode = undefined;
    }
  } else {
    try {
      if (lstatSync(filePath).isSymbolicLink()) {
        throw new Error(SYMLINK_REFUSAL_ERROR);
      }
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
  }
  const tmpPath = join(dir, `.lusor-init-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  try {
    writeFileSync(tmpPath, content, { encoding: "utf8", ...(mode !== undefined ? { mode } : {}) });
    renameSync(tmpPath, filePath);
  } catch (error) {
    try {
      unlinkSync(tmpPath);
    } catch {
    }
    throw error;
  }
}

function apiKeyHeaderValue(client: Exclude<ClientId, "codex">): string {
  switch (client) {
    case "claude-code":
      return `Bearer \${${LUSOR_API_KEY_ENV}}`;
    case "cursor":
      return `Bearer \${env:${LUSOR_API_KEY_ENV}}`;
    case "pi":
      return `Bearer \${${LUSOR_API_KEY_ENV}}`;
    default: {
      const _exhaustive: never = client;
      return _exhaustive;
    }
  }
}

function mergeJsonLusorEntry(
  client: Exclude<ClientId, "codex">,
  existingEntry: Record<string, unknown> | undefined,
  mcpUrl: string,
  auth: InitAuthMode,
): { readonly ok: true; readonly entry: Record<string, unknown> } | { readonly ok: false; readonly error: string } {
  if (existingEntry && existingEntry.headers !== undefined && !isPlainObject(existingEntry.headers)) {
    return { ok: false, error: "mcpServers.lusor.headers must be a JSON object" };
  }

  const nextEntry: Record<string, unknown> = existingEntry ? { ...existingEntry } : {};
  if (client === "claude-code") {
    nextEntry.type = "http";
  }
  nextEntry.url = mcpUrl;

  const nextHeaders: Record<string, unknown> =
    existingEntry && isPlainObject(existingEntry.headers) ? { ...existingEntry.headers } : {};
  for (const key of Object.keys(nextHeaders)) {
    if (key.toLowerCase() === "authorization") {
      delete nextHeaders[key];
    }
  }

  if (auth === "api-key") {
    nextHeaders.Authorization = apiKeyHeaderValue(client);
    nextEntry.headers = nextHeaders;
  } else if (Object.keys(nextHeaders).length > 0) {
    nextEntry.headers = nextHeaders;
  } else {
    delete nextEntry.headers;
  }

  return { ok: true, entry: nextEntry };
}

function configureJsonClient(
  client: Exclude<ClientId, "codex">,
  filePath: string,
  mcpUrl: string,
  auth: InitAuthMode,
  dryRun: boolean,
): InitClientResult {
  const label = CLIENT_METADATA[client].label;
  const target = inspectTargetPath(filePath);
  if (target.kind === "symlink") {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite symbolic link for ${label} config`,
      error: SYMLINK_REFUSAL_ERROR,
    };
  }
  if (target.kind === "other") {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite non-regular file for ${label} config`,
      error: target.error,
    };
  }

  const existed = target.kind === "file";
  let root: Record<string, unknown> = {};

  if (existed) {
    let raw: string;
    try {
      raw = readFileSync(filePath, "utf8");
    } catch (error) {
      const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
      return {
        client,
        path: filePath,
        status: "error",
        auth,
        detail: `Could not read ${label} config`,
        error: code ? `Could not read config file (${code})` : "Could not read config file",
      };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        client,
        path: filePath,
        status: "error",
        auth,
        detail: `Refused to overwrite malformed JSON in ${label} config`,
        error: "Malformed JSON config; file left unchanged",
      };
    }
    if (!isPlainObject(parsed)) {
      return {
        client,
        path: filePath,
        status: "error",
        auth,
        detail: `Refused to overwrite non-object JSON in ${label} config`,
        error: "Root JSON value must be an object",
      };
    }
    root = { ...parsed };
  }

  if (root.mcpServers !== undefined && !isPlainObject(root.mcpServers)) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite invalid mcpServers field in ${label} config`,
      error: "mcpServers must be a JSON object",
    };
  }

  const existingServers = isPlainObject(root.mcpServers) ? root.mcpServers : {};
  const existingLusorRaw = Object.hasOwn(existingServers, "lusor") ? existingServers.lusor : undefined;
  if (existingLusorRaw !== undefined && !isPlainObject(existingLusorRaw)) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite invalid mcpServers.lusor field in ${label} config`,
      error: "mcpServers.lusor must be a JSON object",
    };
  }

  const merged = mergeJsonLusorEntry(client, existingLusorRaw, mcpUrl, auth);
  if (!merged.ok) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite invalid mcpServers.lusor entry in ${label} config`,
      error: merged.error,
    };
  }

  if (existingLusorRaw !== undefined && deepEqual(existingLusorRaw, merged.entry)) {
    return {
      client,
      path: filePath,
      status: "unchanged",
      auth,
      detail: `${label} already configured for Lusor (${auth})`,
    };
  }

  const updatedRoot: Record<string, unknown> = {
    ...root,
    mcpServers: {
      ...existingServers,
      lusor: merged.entry,
    },
  };
  const nextContent = `${JSON.stringify(updatedRoot, null, 2)}\n`;

  if (dryRun) {
    return {
      client,
      path: filePath,
      status: existed ? "would_update" : "would_create",
      auth,
      detail: existed
        ? `Would update ${label} config with Lusor MCP (${auth})`
        : `Would create ${label} config with Lusor MCP (${auth})`,
    };
  }

  try {
    writeFileAtomic(filePath, nextContent, existed);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Failed to write ${label} config`,
      error: message,
    };
  }

  return {
    client,
    path: filePath,
    status: existed ? "updated" : "created",
    auth,
    detail: existed
      ? `Updated ${label} config with Lusor MCP (${auth})`
      : `Created ${label} config with Lusor MCP (${auth})`,
  };
}

interface TomlScanState {
  readonly multilineString: '"""' | "'''" | null;
  readonly bracketDepth: number;
  readonly braceDepth: number;
}

const NEUTRAL_TOML_STATE: TomlScanState = {
  multilineString: null,
  bracketDepth: 0,
  braceDepth: 0,
};

function isNeutralTomlState(state: TomlScanState): boolean {
  return state.multilineString === null && state.bracketDepth === 0 && state.braceDepth === 0;
}

function advanceTomlScanState(line: string, state: TomlScanState): TomlScanState {
  let multilineString = state.multilineString;
  let bracketDepth = state.bracketDepth;
  let braceDepth = state.braceDepth;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (multilineString === '"""') {
      if (char === "\\") {
        i += 1;
        continue;
      }
      if (line.startsWith('"""', i)) {
        multilineString = null;
        i += 2;
      }
      continue;
    }
    if (multilineString === "'''") {
      if (line.startsWith("'''", i)) {
        multilineString = null;
        i += 2;
      }
      continue;
    }
    if (char === "#") break;
    if (line.startsWith('"""', i)) {
      multilineString = '"""';
      i += 2;
    } else if (line.startsWith("'''", i)) {
      multilineString = "'''";
      i += 2;
    } else if (char === '"') {
      i += 1;
      while (i < line.length) {
        if (line[i] === "\\") {
          i += 2;
          continue;
        }
        if (line[i] === '"') break;
        i += 1;
      }
    } else if (char === "'") {
      i += 1;
      while (i < line.length && line[i] !== "'") i += 1;
    } else if (char === "[") {
      bracketDepth += 1;
    } else if (char === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (char === "{") {
      braceDepth += 1;
    } else if (char === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
    }
  }
  return { multilineString, bracketDepth, braceDepth };
}

const LUSOR_TOML_HEADER_RE = /^\s*\[\s*mcp_servers\.(?:lusor|"lusor"|'lusor')\s*\](?:\s*#.*)?$/;
const LUSOR_TOML_TABLE_HEADER_RE =
  /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:lusor|"lusor"|'lusor')(?:\s*\.\s*(?:[A-Za-z0-9_-]+|"[^"\\]*"|'[^']*'))*\s*\](?:\s*#.*)?$/;
const ANY_TOML_HEADER_RE = /^\s*\[/;
const SINGLE_TOML_KEY_ASSIGN_RE = /^(\s*)(?:([A-Za-z0-9_-]+)|"([^"\\]*)"|'([^']*)')\s*=/;
const CODEX_HEADER_TABLE_KEYS = ["http_headers", "env_http_headers"] as const;
type CodexHeaderTableKey = (typeof CODEX_HEADER_TABLE_KEYS)[number];
const CODEX_HEADER_TABLE_REGEXES: Record<CodexHeaderTableKey, RegExp> = {
  http_headers:
    /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:lusor|"lusor"|'lusor')\s*\.\s*(?:http_headers|"http_headers"|'http_headers')\s*\](?:\s*#.*)?$/,
  env_http_headers:
    /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:lusor|"lusor"|'lusor')\s*\.\s*(?:env_http_headers|"env_http_headers"|'env_http_headers')\s*\](?:\s*#.*)?$/,
};

function stripCodexAuthHeaders(
  existingLusor: Record<string, unknown> | undefined,
): {
  readonly cleaned: Record<string, unknown>;
  readonly strippedTables: readonly CodexHeaderTableKey[];
} {
  const cleaned: Record<string, unknown> = existingLusor ? { ...existingLusor } : {};
  const strippedTables: CodexHeaderTableKey[] = [];

  for (const tableKey of CODEX_HEADER_TABLE_KEYS) {
    const rawTable = Object.hasOwn(cleaned, tableKey) ? cleaned[tableKey] : undefined;
    if (!isPlainObject(rawTable)) continue;

    const nextTable: Record<string, unknown> = {};
    let removed = false;
    for (const [key, value] of Object.entries(rawTable)) {
      if (key.toLowerCase() === "authorization") {
        removed = true;
      } else {
        nextTable[key] = value;
      }
    }

    if (!removed) continue;
    strippedTables.push(tableKey);
    if (Object.keys(nextTable).length > 0) {
      cleaned[tableKey] = nextTable;
    } else {
      delete cleaned[tableKey];
    }
  }

  return { cleaned, strippedTables };
}

function patchCodexHeaderSubtableSection(headerLine: string, bodyLines: readonly string[]): string[] {
  const patchedBody: string[] = [];
  let remainingStatements = 0;

  for (let i = 0; i < bodyLines.length; ) {
    const line = bodyLines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      patchedBody.push(line);
      i += 1;
      continue;
    }

    const stmtStart = i;
    let scanState = advanceTomlScanState(line, NEUTRAL_TOML_STATE);
    while (!isNeutralTomlState(scanState) && i + 1 < bodyLines.length) {
      i += 1;
      scanState = advanceTomlScanState(bodyLines[i] ?? "", scanState);
    }
    const stmtEnd = i;
    i += 1;

    const keyMatch = SINGLE_TOML_KEY_ASSIGN_RE.exec(line);
    const keyName = keyMatch?.[2] ?? keyMatch?.[3] ?? keyMatch?.[4];
    if (keyName !== undefined && keyName.toLowerCase() === "authorization") {
      continue;
    }

    remainingStatements += 1;
    for (let j = stmtStart; j <= stmtEnd; j += 1) {
      patchedBody.push(bodyLines[j] ?? "");
    }
  }

  if (remainingStatements > 0) {
    return [headerLine, ...patchedBody];
  }

  const headerCommentMatch = /#.*$/.exec(headerLine);
  const leadingComment = headerCommentMatch ? [headerCommentMatch[0]] : [];
  const hasComments = leadingComment.length > 0 || patchedBody.some((line) => line.trim().startsWith("#"));
  return hasComments ? [...leadingComment, ...patchedBody] : [];
}

function renderCodexLusorSection(mcpUrl: string, auth: InitAuthMode): string[] {
  return [
    "[mcp_servers.lusor]",
    `url = ${JSON.stringify(mcpUrl)}`,
    ...(auth === "api-key" ? [`bearer_token_env_var = ${JSON.stringify(LUSOR_API_KEY_ENV)}`] : []),
  ];
}

function patchCodexLusorSectionBody(
  bodyLines: readonly string[],
  hasFollowingHeader: boolean,
  mcpUrl: string,
  auth: InitAuthMode,
): string[] {
  const patched: string[] = [];
  let sawUrl = false;
  let sawBearer = false;

  for (let i = 0; i < bodyLines.length; ) {
    const line = bodyLines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      patched.push(line);
      i += 1;
      continue;
    }

    const stmtStart = i;
    let scanState = advanceTomlScanState(line, NEUTRAL_TOML_STATE);
    while (!isNeutralTomlState(scanState) && i + 1 < bodyLines.length) {
      i += 1;
      scanState = advanceTomlScanState(bodyLines[i] ?? "", scanState);
    }
    const stmtEnd = i;
    i += 1;

    const keyMatch = SINGLE_TOML_KEY_ASSIGN_RE.exec(line);
    const indent = keyMatch?.[1] ?? "";
    const keyName = keyMatch?.[2] ?? keyMatch?.[3] ?? keyMatch?.[4];

    if (keyName === "url") {
      patched.push(`${indent}url = ${JSON.stringify(mcpUrl)}`);
      sawUrl = true;
    } else if (keyName === "bearer_token_env_var") {
      if (auth === "api-key") {
        patched.push(`${indent}bearer_token_env_var = ${JSON.stringify(LUSOR_API_KEY_ENV)}`);
        sawBearer = true;
      }
    } else {
      for (let j = stmtStart; j <= stmtEnd; j += 1) {
        patched.push(bodyLines[j] ?? "");
      }
    }
  }

  const insertLines: string[] = [];
  if (!sawUrl) insertLines.push(`url = ${JSON.stringify(mcpUrl)}`);
  if (auth === "api-key" && !sawBearer) insertLines.push(`bearer_token_env_var = ${JSON.stringify(LUSOR_API_KEY_ENV)}`);

  if (insertLines.length > 0) {
    let insertAt = patched.length;
    if (hasFollowingHeader) {
      while (insertAt > 0) {
        const prev = (patched[insertAt - 1] ?? "").trim();
        if (prev === "" || prev.startsWith("#")) {
          insertAt -= 1;
        } else {
          break;
        }
      }
    } else {
      while (insertAt > 0 && (patched[insertAt - 1] ?? "").trim() === "") {
        insertAt -= 1;
      }
    }
    patched.splice(insertAt, 0, ...insertLines);
  }

  return patched;
}

function buildUpdatedCodexToml(
  existingText: string,
  parsed: Record<string, unknown>,
  expectedLusor: Record<string, unknown>,
  strippedTables: readonly CodexHeaderTableKey[],
  mcpUrl: string,
  auth: InitAuthMode,
): { readonly ok: true; readonly content: string } | { readonly ok: false; readonly error: string } {
  const existingServers = isPlainObject(parsed.mcp_servers) ? parsed.mcp_servers : undefined;
  const hasExistingLusor = Boolean(existingServers && Object.hasOwn(existingServers, "lusor"));
  const eol = existingText.includes("\r\n") ? "\r\n" : "\n";
  const lines = existingText.split(/\r?\n/);

  const headerIndices: number[] = [];
  const lusorHeaders: number[] = [];
  const headerSubtables: Record<CodexHeaderTableKey, number[]> = {
    http_headers: [],
    env_http_headers: [],
  };
  let scanState = NEUTRAL_TOML_STATE;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (isNeutralTomlState(scanState)) {
      if (ANY_TOML_HEADER_RE.test(line)) headerIndices.push(i);
      if (LUSOR_TOML_HEADER_RE.test(line)) lusorHeaders.push(i);
      for (const tableKey of CODEX_HEADER_TABLE_KEYS) {
        if (CODEX_HEADER_TABLE_REGEXES[tableKey].test(line)) {
          headerSubtables[tableKey].push(i);
        }
      }
    }
    scanState = advanceTomlScanState(line, scanState);
  }

  const [firstLusorHeader] = lusorHeaders;
  let candidate: string;
  if (!hasExistingLusor && lusorHeaders.length === 0) {
    const sectionLines = renderCodexLusorSection(mcpUrl, auth);
    const trimmedRight = existingText.replace(/[ \t\r\n]+$/, "");
    candidate = trimmedRight.length > 0
      ? `${trimmedRight}${eol}${eol}${sectionLines.join(eol)}${eol}`
      : `${sectionLines.join(eol)}${eol}`;
  } else if (lusorHeaders.length === 1 && firstLusorHeader !== undefined) {
    const patches: { readonly startIndex: number; readonly sectionEnd: number; readonly replacement: readonly string[] }[] =
      [];

    const lusorNextHeader = headerIndices.find((index) => index > firstLusorHeader);
    const lusorSectionEnd = lusorNextHeader ?? lines.length;
    const lusorBodyLines = lines.slice(firstLusorHeader + 1, lusorSectionEnd);
    const patchedLusorBody = patchCodexLusorSectionBody(lusorBodyLines, lusorNextHeader !== undefined, mcpUrl, auth);
    patches.push({
      startIndex: firstLusorHeader,
      sectionEnd: lusorSectionEnd,
      replacement: [lines[firstLusorHeader] ?? "", ...patchedLusorBody],
    });

    for (const tableKey of strippedTables) {
      const subtableHeaders = headerSubtables[tableKey];
      const [subtableStart] = subtableHeaders;
      if (subtableHeaders.length !== 1 || subtableStart === undefined) {
        return {
          ok: false,
          error: `Existing mcp_servers.lusor.${tableKey} uses an inline or dotted TOML form that cannot be patched losslessly; file left unchanged`,
        };
      }
      const subtableNextHeader = headerIndices.find((index) => index > subtableStart);
      const subtableEnd = subtableNextHeader ?? lines.length;
      const subtableBody = lines.slice(subtableStart + 1, subtableEnd);
      patches.push({
        startIndex: subtableStart,
        sectionEnd: subtableEnd,
        replacement: patchCodexHeaderSubtableSection(lines[subtableStart] ?? "", subtableBody),
      });
    }

    const nextLines = [...lines];
    for (const patch of [...patches].sort((a, b) => b.startIndex - a.startIndex)) {
      nextLines.splice(patch.startIndex, patch.sectionEnd - patch.startIndex, ...patch.replacement);
    }
    candidate = `${nextLines.join(eol).replace(/(?:\r?\n)*$/, "")}${eol}`;
  } else {
    return {
      ok: false,
      error: "Existing mcp_servers.lusor uses an inline or dotted TOML form that cannot be patched losslessly; file left unchanged",
    };
  }

  let reparsed: unknown;
  try {
    reparsed = parseToml(candidate);
  } catch {
    return {
      ok: false,
      error: "Existing mcp_servers table cannot be patched losslessly; file left unchanged",
    };
  }

  const expectedDoc: Record<string, unknown> = {
    ...parsed,
    mcp_servers: {
      ...(existingServers ?? {}),
      lusor: expectedLusor,
    },
  };
  if (!isPlainObject(reparsed) || !deepEqual(reparsed, expectedDoc)) {
    return {
      ok: false,
      error: "Existing [mcp_servers.lusor] entry cannot be patched losslessly; file left unchanged",
    };
  }
  return { ok: true, content: candidate };
}

function configureCodexClient(
  filePath: string,
  mcpUrl: string,
  auth: InitAuthMode,
  dryRun: boolean,
): InitClientResult {
  const client: ClientId = "codex";
  const label = CLIENT_METADATA[client].label;
  const target = inspectTargetPath(filePath);
  if (target.kind === "symlink") {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite symbolic link for ${label} config`,
      error: SYMLINK_REFUSAL_ERROR,
    };
  }
  if (target.kind === "other") {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite non-regular file for ${label} config`,
      error: target.error,
    };
  }

  const existed = target.kind === "file";
  let existingText = "";
  let parsed: Record<string, unknown> = {};

  if (existed) {
    try {
      existingText = readFileSync(filePath, "utf8");
    } catch (error) {
      const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
      return {
        client,
        path: filePath,
        status: "error",
        auth,
        detail: `Could not read ${label} config`,
        error: code ? `Could not read config file (${code})` : "Could not read config file",
      };
    }
    let rawParsed: unknown;
    try {
      rawParsed = parseToml(existingText);
    } catch {
      return {
        client,
        path: filePath,
        status: "error",
        auth,
        detail: `Refused to overwrite malformed TOML in ${label} config`,
        error: "Malformed TOML config; file left unchanged",
      };
    }
    if (!isPlainObject(rawParsed)) {
      return {
        client,
        path: filePath,
        status: "error",
        auth,
        detail: `Refused to overwrite invalid ${label} config`,
        error: "Root TOML document must be a table",
      };
    }
    parsed = rawParsed;
  }

  if (parsed.mcp_servers !== undefined && !isPlainObject(parsed.mcp_servers)) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite invalid mcp_servers value in ${label} config`,
      error: "mcp_servers must be a TOML table",
    };
  }

  const existingServers = isPlainObject(parsed.mcp_servers) ? parsed.mcp_servers : undefined;
  const existingLusorRaw = existingServers && Object.hasOwn(existingServers, "lusor") ? existingServers.lusor : undefined;
  if (existingLusorRaw !== undefined && !isPlainObject(existingLusorRaw)) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Refused to overwrite invalid mcp_servers.lusor value in ${label} config`,
      error: "mcp_servers.lusor must be a TOML table",
    };
  }

  const { cleaned: expectedLusor, strippedTables } = stripCodexAuthHeaders(existingLusorRaw);
  expectedLusor.url = mcpUrl;
  if (auth === "api-key") {
    expectedLusor.bearer_token_env_var = LUSOR_API_KEY_ENV;
  } else {
    delete expectedLusor.bearer_token_env_var;
  }

  if (existingLusorRaw !== undefined && deepEqual(existingLusorRaw, expectedLusor)) {
    return {
      client,
      path: filePath,
      status: "unchanged",
      auth,
      detail: `${label} already configured for Lusor (${auth})`,
    };
  }

  const built = buildUpdatedCodexToml(existingText, parsed, expectedLusor, strippedTables, mcpUrl, auth);
  if (!built.ok) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Could not safely update ${label} config`,
      error: built.error,
    };
  }

  if (dryRun) {
    return {
      client,
      path: filePath,
      status: existed ? "would_update" : "would_create",
      auth,
      detail: existed
        ? `Would update ${label} config with Lusor MCP (${auth})`
        : `Would create ${label} config with Lusor MCP (${auth})`,
    };
  }

  try {
    writeFileAtomic(filePath, built.content, existed);
  } catch (error) {
    return {
      client,
      path: filePath,
      status: "error",
      auth,
      detail: `Failed to write ${label} config`,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  return {
    client,
    path: filePath,
    status: existed ? "updated" : "created",
    auth,
    detail: existed
      ? `Updated ${label} config with Lusor MCP (${auth})`
      : `Created ${label} config with Lusor MCP (${auth})`,
  };
}

function uniqueClientIds(...lists: readonly (readonly ClientId[])[]): ClientId[] {
  const found = new Set<ClientId>();
  for (const list of lists) {
    for (const id of list) found.add(id);
  }
  return ALL_CLIENTS.filter((id) => found.has(id));
}

function detectRemoveClients(
  scope: InitScope,
  homeDir: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): ClientId[] {
  return uniqueClientIds(
    detectInstalledClients(homeDir, env, platform),
    detectClientsWithConfigFiles(scope, homeDir, cwd),
  );
}

function resolveSelectedClients(
  options: { readonly all?: boolean; readonly clients?: readonly ClientId[] },
  detected: readonly ClientId[],
): { readonly targetClients: readonly ClientId[]; readonly explicitSelection: boolean } {
  if (options.all && options.clients && options.clients.length > 0) {
    throw new InitRefusal("bad_request", "--all and --client cannot be used together");
  }
  if (options.all) {
    return { targetClients: ALL_CLIENTS, explicitSelection: true };
  }
  if (options.clients && options.clients.length > 0) {
    return { targetClients: Array.from(new Set(options.clients)), explicitSelection: true };
  }
  return { targetClients: detected, explicitSelection: false };
}

function expectedCodexDocWithoutLusor(parsed: Record<string, unknown>): Record<string, unknown> {
  const expectedDoc: Record<string, unknown> = { ...parsed };
  if (!isPlainObject(parsed.mcp_servers)) return expectedDoc;
  const nextServers: Record<string, unknown> = { ...parsed.mcp_servers };
  delete nextServers.lusor;
  if (Object.keys(nextServers).length > 0) {
    expectedDoc.mcp_servers = nextServers;
  } else {
    delete expectedDoc.mcp_servers;
  }
  return expectedDoc;
}

function codexDocsMatchWithoutLusor(reparsed: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  if (deepEqual(reparsed, expected)) return true;
  if (
    isPlainObject(reparsed.mcp_servers) &&
    Object.keys(reparsed.mcp_servers).length === 0 &&
    expected.mcp_servers === undefined
  ) {
    const rest: Record<string, unknown> = { ...reparsed };
    delete rest.mcp_servers;
    return deepEqual(rest, expected);
  }
  return false;
}

function lastTomlStatementOffset(bodyLines: readonly string[]): number | undefined {
  let lastEnd: number | undefined;
  for (let i = 0; i < bodyLines.length; ) {
    const line = bodyLines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      i += 1;
      continue;
    }
    let scanState = advanceTomlScanState(line, NEUTRAL_TOML_STATE);
    while (!isNeutralTomlState(scanState) && i + 1 < bodyLines.length) {
      i += 1;
      scanState = advanceTomlScanState(bodyLines[i] ?? "", scanState);
    }
    lastEnd = i;
    i += 1;
  }
  return lastEnd;
}

function buildRemovedCodexToml(
  existingText: string,
  parsed: Record<string, unknown>,
): { readonly ok: true; readonly content: string } | { readonly ok: false; readonly error: string } {
  const eol = existingText.includes("\r\n") ? "\r\n" : "\n";
  const lines = existingText.split(/\r?\n/);

  const headerIndices: number[] = [];
  const lusorHeaders: number[] = [];
  let scanState = NEUTRAL_TOML_STATE;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (isNeutralTomlState(scanState)) {
      if (ANY_TOML_HEADER_RE.test(line)) {
        headerIndices.push(i);
        if (LUSOR_TOML_TABLE_HEADER_RE.test(line)) lusorHeaders.push(i);
      }
    }
    scanState = advanceTomlScanState(line, scanState);
  }

  if (lusorHeaders.length === 0) {
    return {
      ok: false,
      error: "Existing mcp_servers.lusor uses an inline or dotted TOML form that cannot be patched losslessly; file left unchanged",
    };
  }

  const nextLines = [...lines];
  for (const startIndex of [...lusorHeaders].sort((a, b) => b - a)) {
    const nextHeader = headerIndices.find((index) => index > startIndex);
    const sectionEnd = nextHeader ?? lines.length;
    const bodyLines = lines.slice(startIndex + 1, sectionEnd);
    const lastStatement = lastTomlStatementOffset(bodyLines);
    const removeCount = lastStatement === undefined ? 1 : lastStatement + 2;
    nextLines.splice(startIndex, removeCount);
  }

  const candidate = `${nextLines.join(eol).replace(/(?:\r?\n)*$/, "")}${eol}`;

  let reparsed: unknown;
  try {
    reparsed = parseToml(candidate);
  } catch {
    return {
      ok: false,
      error: "Existing mcp_servers table cannot be patched losslessly; file left unchanged",
    };
  }
  if (!isPlainObject(reparsed) || !codexDocsMatchWithoutLusor(reparsed, expectedCodexDocWithoutLusor(parsed))) {
    return {
      ok: false,
      error: "Existing [mcp_servers.lusor] entry cannot be patched losslessly; file left unchanged",
    };
  }
  return { ok: true, content: candidate };
}

function inspectRemoveTarget(
  client: ClientId,
  filePath: string,
): InitRemoveClientResult | { readonly kind: "missing" } | { readonly kind: "file" } {
  const label = CLIENT_METADATA[client].label;
  const target = inspectTargetPath(filePath);
  if (target.kind === "symlink") {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite symbolic link for ${label} config`,
      error: SYMLINK_REFUSAL_ERROR,
    };
  }
  if (target.kind === "other") {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite non-regular file for ${label} config`,
      error: target.error,
    };
  }
  if (target.kind === "missing") return { kind: "missing" };
  return { kind: "file" };
}

function writeRemoveResult(
  client: ClientId,
  filePath: string,
  content: string,
  dryRun: boolean,
): InitRemoveClientResult {
  const label = CLIENT_METADATA[client].label;
  if (dryRun) {
    return {
      client,
      path: filePath,
      status: "would_remove",
      detail: `Would remove Lusor MCP from ${label} config`,
    };
  }
  try {
    writeFileAtomic(filePath, content, true);
  } catch (error) {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Failed to write ${label} config`,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  return {
    client,
    path: filePath,
    status: "removed",
    detail: `Removed Lusor MCP from ${label} config`,
  };
}

function removeJsonClient(client: Exclude<ClientId, "codex">, filePath: string, dryRun: boolean): InitRemoveClientResult {
  const label = CLIENT_METADATA[client].label;
  const inspected = inspectRemoveTarget(client, filePath);
  if (!("kind" in inspected)) return inspected;
  if (inspected.kind === "missing") {
    return {
      client,
      path: filePath,
      status: "not_configured",
      detail: `${label} is not configured for Lusor`,
    };
  }

  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Could not read ${label} config`,
      error: code ? `Could not read config file (${code})` : "Could not read config file",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite malformed JSON in ${label} config`,
      error: "Malformed JSON config; file left unchanged",
    };
  }
  if (!isPlainObject(parsed)) {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite non-object JSON in ${label} config`,
      error: "Root JSON value must be an object",
    };
  }

  if (parsed.mcpServers !== undefined && !isPlainObject(parsed.mcpServers)) {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite invalid mcpServers field in ${label} config`,
      error: "mcpServers must be a JSON object",
    };
  }

  const existingServers = isPlainObject(parsed.mcpServers) ? parsed.mcpServers : undefined;
  if (!existingServers || !Object.hasOwn(existingServers, "lusor")) {
    return {
      client,
      path: filePath,
      status: "not_configured",
      detail: `${label} is not configured for Lusor`,
    };
  }

  const nextRoot: Record<string, unknown> = { ...parsed };
  const nextServers: Record<string, unknown> = { ...existingServers };
  delete nextServers.lusor;
  nextRoot.mcpServers = nextServers;
  return writeRemoveResult(client, filePath, `${JSON.stringify(nextRoot, null, 2)}\n`, dryRun);
}

function removeCodexClient(filePath: string, dryRun: boolean): InitRemoveClientResult {
  const client: ClientId = "codex";
  const label = CLIENT_METADATA[client].label;
  const inspected = inspectRemoveTarget(client, filePath);
  if (!("kind" in inspected)) return inspected;
  if (inspected.kind === "missing") {
    return {
      client,
      path: filePath,
      status: "not_configured",
      detail: `${label} is not configured for Lusor`,
    };
  }

  let existingText: string;
  try {
    existingText = readFileSync(filePath, "utf8");
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Could not read ${label} config`,
      error: code ? `Could not read config file (${code})` : "Could not read config file",
    };
  }

  let rawParsed: unknown;
  try {
    rawParsed = parseToml(existingText);
  } catch {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite malformed TOML in ${label} config`,
      error: "Malformed TOML config; file left unchanged",
    };
  }
  if (!isPlainObject(rawParsed)) {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite invalid ${label} config`,
      error: "Root TOML document must be a table",
    };
  }

  if (rawParsed.mcp_servers !== undefined && !isPlainObject(rawParsed.mcp_servers)) {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Refused to overwrite invalid mcp_servers value in ${label} config`,
      error: "mcp_servers must be a TOML table",
    };
  }

  const existingServers = isPlainObject(rawParsed.mcp_servers) ? rawParsed.mcp_servers : undefined;
  if (!existingServers || !Object.hasOwn(existingServers, "lusor")) {
    return {
      client,
      path: filePath,
      status: "not_configured",
      detail: `${label} is not configured for Lusor`,
    };
  }

  const built = buildRemovedCodexToml(existingText, rawParsed);
  if (!built.ok) {
    return {
      client,
      path: filePath,
      status: "error",
      detail: `Could not safely update ${label} config`,
      error: built.error,
    };
  }

  return writeRemoveResult(client, filePath, built.content, dryRun);
}

function buildNextSteps(
  configured: readonly ClientId[],
  auth: InitAuthMode,
  scope: InitScope,
  dryRun: boolean,
  explicitSelection: boolean,
): string[] {
  if (configured.length === 0) {
    if (!explicitSelection) {
      return [
        "No supported AI clients (Claude Code, Cursor, Codex, Pi) were detected.",
        "Re-run with --all to configure all four clients, or --client <claude-code|cursor|codex|pi> to pick specific clients.",
      ];
    }
    return ["Fix the reported config errors above and re-run lusor init."];
  }

  const steps: string[] = [];
  if (dryRun) {
    steps.push("Dry run only: re-run without --dry-run to write the files.");
  }
  if (auth === "api-key") {
    steps.push(`Export ${LUSOR_API_KEY_ENV} from https://app.lusor.ai (API keys) before starting your AI client.`);
  }

  for (const client of configured) {
    switch (client) {
      case "claude-code":
        steps.push(
          auth === "oauth"
            ? "Claude Code: run /mcp, select lusor, and choose Authenticate to sign in."
            : "Claude Code: restart or run /mcp to connect to lusor using LUSOR_API_KEY.",
        );
        break;
      case "cursor":
        steps.push(
          auth === "oauth"
            ? "Cursor: open Cursor Settings -> MCP and start sign-in next to lusor."
            : "Cursor: open Cursor Settings -> MCP to verify lusor is connected with LUSOR_API_KEY.",
        );
        break;
      case "codex":
        steps.push(
          auth === "oauth"
            ? "Codex: run `codex mcp login lusor` to sign in in your browser."
            : "Codex: start codex with LUSOR_API_KEY exported in your shell.",
        );
        break;
      case "pi":
        steps.push(
          auth === "oauth"
            ? "Pi: run `pi mcp login lusor` (or `/mcp login lusor` in a session) and `pi mcp list` to verify. For native Pi tools, you can also run `pi install npm:@lusor/pi-phone-use`."
            : "Pi: run `pi mcp list` with LUSOR_API_KEY exported to verify. For native Pi tools, you can also run `pi install npm:@lusor/pi-phone-use`.",
        );
        if (scope === "project") {
          steps.push("Pi: project-level .pi/mcp.json applies once you trust this project directory in Pi.");
        }
        break;
      default: {
        const _exhaustive: never = client;
        void _exhaustive;
      }
    }
  }

  return steps;
}

export function runInit(options: InitOptions = {}): InitReport {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? homedir();
  const cwd = options.cwd ?? process.cwd();
  const platform = options.platform ?? process.platform;
  const auth: InitAuthMode = options.auth ?? "oauth";
  const scope: InitScope = options.scope ?? "user";
  const dryRun = Boolean(options.dryRun);

  const resolved = resolveMcpUrl(env);
  if (!resolved.ok) {
    if (resolved.reason === "insecure_http") {
      throw new InitRefusal(
        "bad_request",
        "LUSOR_MCP_URL must use https:// (http:// is allowed only for loopback addresses: 127.0.0.1, localhost, [::1])",
      );
    }
    throw new InitRefusal(
      "bad_request",
      "LUSOR_MCP_URL must be an https:// (or loopback http://) address with no user name, password, query or fragment",
    );
  }
  const mcpUrl = resolved.url;

  const detected = detectInstalledClients(homeDir, env, platform);
  const { targetClients, explicitSelection } = resolveSelectedClients(options, detected);

  const results: InitClientResult[] = targetClients.map((client) => {
    const filePath = clientConfigPath(client, scope, homeDir, cwd);
    if (client === "codex") {
      return configureCodexClient(filePath, mcpUrl, auth, dryRun);
    }
    return configureJsonClient(client, filePath, mcpUrl, auth, dryRun);
  });

  const configured = results
    .filter((result) => result.status !== "error")
    .map((result) => result.client);
  const ok = results.every((result) => result.status !== "error");

  return {
    ok,
    dryRun,
    auth,
    scope,
    mcpUrl,
    detected,
    configured,
    results,
    nextSteps: buildNextSteps(configured, auth, scope, dryRun, explicitSelection),
  };
}

export function runInitRemove(options: InitRemoveOptions = {}): InitRemoveReport {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? homedir();
  const cwd = options.cwd ?? process.cwd();
  const platform = options.platform ?? process.platform;
  const scope: InitScope = options.scope ?? "user";
  const dryRun = Boolean(options.dryRun);

  const detected = detectRemoveClients(scope, homeDir, cwd, env, platform);
  const { targetClients } = resolveSelectedClients(options, detected);

  const results: InitRemoveClientResult[] = targetClients.map((client) => {
    const filePath = clientConfigPath(client, scope, homeDir, cwd);
    if (client === "codex") {
      return removeCodexClient(filePath, dryRun);
    }
    return removeJsonClient(client, filePath, dryRun);
  });

  const removed = results
    .filter((result) => result.status === "removed" || result.status === "would_remove")
    .map((result) => result.client);
  const ok = results.every((result) => result.status !== "error");

  return {
    ok,
    action: "remove",
    dryRun,
    scope,
    detected,
    removed,
    results,
  };
}

function parseClientList(rawValues: readonly string[]): ClientId[] {
  const clients: ClientId[] = [];
  for (const raw of rawValues) {
    const parts = raw.split(",").map((part) => part.trim());
    if (parts.length === 0 || parts.every((part) => !part)) {
      throw new InitRefusal("bad_request", "--client needs at least one client name (claude-code, cursor, codex, pi)");
    }
    for (const part of parts) {
      if (!part) continue;
      const normalized = normalizeClientId(part);
      if (!normalized) {
        throw new InitRefusal(
          "bad_request",
          `unknown client "${part}"; supported clients are claude-code (alias: claude), cursor, codex, pi`,
        );
      }
      if (!clients.includes(normalized)) clients.push(normalized);
    }
  }
  return clients;
}

export function runInitCommand(argv: string[], overrides: Partial<InitOptions> = {}): number {
  try {
    const { values, positionals, tokens } = parseArgs({
      args: argv,
      options: INIT_FLAGS,
      allowPositionals: true,
      strict: false,
      tokens: true,
    });

    if (values.help === true) {
      process.stdout.write(INIT_USAGE);
      return 0;
    }

    if (positionals.length > 0) {
      throw new InitRefusal("bad_request", `init takes no positional arguments (got "${positionals[0]}")`);
    }

    const seenSingle = new Set<string>();
    const rawClients: string[] = [];

    for (const token of tokens) {
      if (token.kind !== "option") continue;
      if (!(token.name in INIT_FLAGS)) {
        throw new InitRefusal("unsupported_option", `--${token.name} is not an option of lusor init`);
      }
      if (token.name === "all" || token.name === "dry-run" || token.name === "remove") {
        if (token.value !== undefined) throw new InitRefusal("bad_request", `--${token.name} takes no value`);
        continue;
      }
      if (token.name === "client") {
        if (typeof token.value !== "string" || !token.value.trim()) {
          throw new InitRefusal("bad_request", "--client needs a value (claude-code, cursor, codex, pi)");
        }
        rawClients.push(token.value);
        continue;
      }
      if (token.name === "auth" || token.name === "scope") {
        if (typeof token.value !== "string" || !token.value.trim()) {
          throw new InitRefusal("bad_request", `--${token.name} needs a value`);
        }
        if (seenSingle.has(token.name)) {
          throw new InitRefusal("bad_request", `--${token.name} is given more than once`);
        }
        seenSingle.add(token.name);
      }
    }

    const remove = values.remove === true;
    const authRaw = typeof values.auth === "string" ? values.auth.trim().toLowerCase() : undefined;
    if (remove && (authRaw !== undefined || seenSingle.has("auth"))) {
      throw new InitRefusal(
        "invalid_arguments",
        "--remove cannot be combined with --auth; authentication does not apply when removing Lusor MCP configuration",
      );
    }

    let auth: InitAuthMode = overrides.auth ?? "oauth";
    if (authRaw !== undefined) {
      if (authRaw !== "oauth" && authRaw !== "api-key") {
        throw new InitRefusal("bad_request", `--auth must be oauth or api-key, not "${values.auth}"`);
      }
      auth = authRaw;
    }

    const scopeRaw = typeof values.scope === "string" ? values.scope.trim().toLowerCase() : undefined;
    let scope: InitScope = overrides.scope ?? "user";
    if (scopeRaw !== undefined) {
      if (scopeRaw !== "user" && scopeRaw !== "project") {
        throw new InitRefusal("bad_request", `--scope must be user or project, not "${values.scope}"`);
      }
      scope = scopeRaw;
    }

    const clients = rawClients.length > 0 ? parseClientList(rawClients) : overrides.clients;
    const all = values.all === true || overrides.all === true;
    const dryRun = values["dry-run"] === true || overrides.dryRun === true;

    if (remove) {
      const report = runInitRemove({
        all,
        clients,
        scope,
        dryRun,
        homeDir: overrides.homeDir,
        cwd: overrides.cwd,
        env: overrides.env,
        platform: overrides.platform,
      });
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return report.ok ? 0 : 1;
    }

    const report = runInit({
      ...overrides,
      all,
      clients,
      auth,
      scope,
      dryRun,
    });

    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report.ok ? 0 : 1;
  } catch (error) {
    if (error instanceof InitRefusal) {
      process.stdout.write(`${JSON.stringify({ success: false, error: error.message }, null, 2)}\n`);
      return 2;
    }
    throw error;
  }
}

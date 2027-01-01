import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { parse as parseToml } from "smol-toml";

export type ClientId = "claude-code" | "cursor" | "codex" | "pi";
export type InitAuthMode = "oauth" | "api-key";
export type InitScope = "user" | "project";
export type DetectedAuthMode = "oauth" | "api-key" | "provider" | "misconfigured";

export const ALL_CLIENTS: readonly ClientId[] = ["claude-code", "cursor", "codex", "pi"];
export const DEFAULT_MCP_URL = "https://mcp.lusor.ai/mcp";
export const LUSOR_API_KEY_ENV = "LUSOR_API_KEY";

export interface ClientMetadata {
  readonly id: ClientId;
  readonly label: string;
  readonly binary: string;
  readonly format: "json" | "toml";
  readonly userPath: (homeDir: string) => string;
  readonly projectPath: (cwd: string) => string;
  readonly detectionPaths: (homeDir: string) => readonly string[];
}

export const CLIENT_METADATA: Record<ClientId, ClientMetadata> = {
  "claude-code": {
    id: "claude-code",
    label: "Claude Code",
    binary: "claude",
    format: "json",
    userPath: (homeDir) => join(homeDir, ".claude.json"),
    projectPath: (cwd) => join(cwd, ".mcp.json"),
    detectionPaths: (homeDir) => [join(homeDir, ".claude"), join(homeDir, ".claude.json")],
  },
  cursor: {
    id: "cursor",
    label: "Cursor",
    binary: "cursor",
    format: "json",
    userPath: (homeDir) => join(homeDir, ".cursor", "mcp.json"),
    projectPath: (cwd) => join(cwd, ".cursor", "mcp.json"),
    detectionPaths: (homeDir) => [join(homeDir, ".cursor")],
  },
  codex: {
    id: "codex",
    label: "Codex",
    binary: "codex",
    format: "toml",
    userPath: (homeDir) => join(homeDir, ".codex", "config.toml"),
    projectPath: (cwd) => join(cwd, ".codex", "config.toml"),
    detectionPaths: (homeDir) => [join(homeDir, ".codex")],
  },
  pi: {
    id: "pi",
    label: "Pi",
    binary: "pi",
    format: "json",
    userPath: (homeDir) => join(homeDir, ".pi", "agent", "mcp.json"),
    projectPath: (cwd) => join(cwd, ".pi", "mcp.json"),
    detectionPaths: (homeDir) => [join(homeDir, ".pi")],
  },
};

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeClientId(raw: string): ClientId | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "claude" || normalized === "claude-code") return "claude-code";
  if (normalized === "cursor") return "cursor";
  if (normalized === "codex") return "codex";
  if (normalized === "pi") return "pi";
  return undefined;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const ENV_VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function isValidEnvVarName(value: string): boolean {
  return ENV_VAR_NAME_RE.test(value);
}

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTNAMES.has(hostname.trim().toLowerCase());
}

export function parseHttpUrl(raw: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    return undefined;
  }
  return url;
}

export function isSecureOrLoopbackHttpUrl(urlOrRaw: string | URL): boolean {
  const parsed = urlOrRaw instanceof URL ? urlOrRaw : parseHttpUrl(urlOrRaw);
  if (!parsed) return false;
  if (parsed.protocol === "https:") return true;
  return parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname);
}

export function normalizeEndpointUrl(url: URL): string {
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  return `${url.origin}${pathname}`;
}

export type ResolvedMcpUrl =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly url: string; readonly reason: "invalid" | "insecure_http" };

export function resolveMcpUrl(env: NodeJS.ProcessEnv = process.env): ResolvedMcpUrl {
  const raw = env.LUSOR_MCP_URL?.trim();
  if (!raw) return { ok: true, url: DEFAULT_MCP_URL };
  const parsed = parseHttpUrl(raw);
  if (!parsed) return { ok: false, url: DEFAULT_MCP_URL, reason: "invalid" };
  const normalized = normalizeEndpointUrl(parsed);
  if (!isSecureOrLoopbackHttpUrl(parsed)) {
    return { ok: false, url: normalized, reason: "insecure_http" };
  }
  return { ok: true, url: normalized };
}

export function clientConfigPath(client: ClientId, scope: InitScope, homeDir: string, cwd: string): string {
  const meta = CLIENT_METADATA[client];
  return scope === "user" ? meta.userPath(homeDir) : meta.projectPath(cwd);
}

export function isExecutableOnPath(binary: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  const pathEnv = env.PATH ?? "";
  if (!pathEnv) return undefined;
  const extensions = platform === "win32"
    ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
    : [""];
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    for (const ext of extensions) {
      const candidate = join(dir, ext && !binary.toLowerCase().endsWith(ext.toLowerCase()) ? `${binary}${ext}` : binary);
      try {
        accessSync(candidate, platform === "win32" ? constants.F_OK : constants.X_OK);
        if (statSync(candidate).isFile()) return candidate;
      } catch {
      }
    }
  }
  return undefined;
}

export function detectInstalledClients(
  homeDir: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): ClientId[] {
  return ALL_CLIENTS.filter((client) => {
    const meta = CLIENT_METADATA[client];
    if (isExecutableOnPath(meta.binary, env, platform)) return true;
    return meta.detectionPaths(homeDir).some((candidate) => existsSync(candidate));
  });
}

/** `local` is Claude Code's own default scope: `claude mcp add` files the server under the current project in `~/.claude.json`. */
export type InspectedScope = InitScope | "local";

export interface InspectedClientConfig {
  readonly client: ClientId;
  readonly scope: InspectedScope;
  readonly path: string;
  readonly serverName: string;
  readonly url: string;
  readonly authMode: DetectedAuthMode;
  readonly validEnvRef?: boolean;
  readonly envVar?: string;
  readonly envVarSet?: boolean;
}

export interface MalformedClientConfig {
  readonly client: ClientId;
  readonly scope: InitScope;
  readonly path: string;
  readonly reason: string;
}

export interface ClientInspectionReport {
  readonly configured: readonly InspectedClientConfig[];
  readonly malformed: readonly MalformedClientConfig[];
}

function isEnvVarSet(env: NodeJS.ProcessEnv, name: string): boolean {
  return Object.hasOwn(env, name) && Boolean(env[name]?.trim());
}

type AuthHeaderInspection =
  | { readonly kind: "valid_env_ref"; readonly envVarName: string }
  | { readonly kind: "invalid_env_ref" }
  | { readonly kind: "literal" }
  | { readonly kind: "empty" };

function inspectAuthHeaderValue(headerValue: string): AuthHeaderInspection {
  const trimmed = headerValue.trim();
  if (!trimmed) return { kind: "empty" };
  const braced = /\$\{([^}]*)\}/.exec(trimmed);
  if (braced) {
    const inner = braced[1] ?? "";
    const candidate = inner.startsWith("env:") ? inner.slice(4) : inner;
    if (isValidEnvVarName(candidate)) {
      return { kind: "valid_env_ref", envVarName: candidate };
    }
    return { kind: "invalid_env_ref" };
  }
  const bare = /\$([^\s]+)/.exec(trimmed);
  if (bare) {
    const candidate = bare[1] ?? "";
    if (isValidEnvVarName(candidate)) {
      return { kind: "valid_env_ref", envVarName: candidate };
    }
    return { kind: "invalid_env_ref" };
  }
  return { kind: "literal" };
}

type HeaderLookup =
  | { readonly found: false }
  | { readonly found: true; readonly value: unknown };

function findHeaderEntryCaseInsensitive(headers: Record<string, unknown>, target: string): HeaderLookup {
  const lower = target.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return { found: true, value };
  }
  return { found: false };
}

function matchTargetMcpUrl(rawUrl: string, targetMcpUrl: string): string | undefined {
  const parsed = parseHttpUrl(rawUrl);
  const targetParsed = parseHttpUrl(targetMcpUrl);
  if (!parsed || !targetParsed) return undefined;
  const normalized = normalizeEndpointUrl(parsed);
  return normalized === normalizeEndpointUrl(targetParsed) ? normalized : undefined;
}

// INVARIANT: never echo untrusted env var names or raw header values into output.
function envRefMeta(
  envVarName: string,
  env: NodeJS.ProcessEnv,
): { readonly authMode: "api-key"; readonly validEnvRef: true; readonly envVar?: string; readonly envVarSet: boolean } {
  return {
    authMode: "api-key",
    validEnvRef: true,
    ...(envVarName === LUSOR_API_KEY_ENV ? { envVar: LUSOR_API_KEY_ENV } : {}),
    envVarSet: isEnvVarSet(env, envVarName),
  };
}

function inspectEnvRefField(
  rawValue: unknown,
  env: NodeJS.ProcessEnv,
): Pick<InspectedClientConfig, "authMode" | "validEnvRef" | "envVar" | "envVarSet"> {
  if (typeof rawValue !== "string") {
    return { authMode: "misconfigured", validEnvRef: false, envVarSet: false };
  }
  const trimmed = rawValue.trim();
  if (!trimmed || !isValidEnvVarName(trimmed)) {
    return { authMode: "misconfigured", validEnvRef: false, envVarSet: false };
  }
  return envRefMeta(trimmed, env);
}

function inspectAuthHeaderField(
  rawValue: unknown,
  env: NodeJS.ProcessEnv,
): Pick<InspectedClientConfig, "authMode" | "validEnvRef" | "envVar" | "envVarSet"> {
  if (typeof rawValue !== "string") {
    return { authMode: "misconfigured", validEnvRef: false, envVarSet: false };
  }
  const inspected = inspectAuthHeaderValue(rawValue);
  switch (inspected.kind) {
    case "valid_env_ref":
      return envRefMeta(inspected.envVarName, env);
    case "literal":
      return { authMode: "api-key", validEnvRef: false, envVarSet: false };
    case "invalid_env_ref":
    case "empty":
      return { authMode: "misconfigured", validEnvRef: false, envVarSet: false };
    default: {
      const _exhaustive: never = inspected;
      return _exhaustive;
    }
  }
}

/**
 * The directory Claude Code files `cwd`'s local-scope servers under: the repository's root, shared by its linked
 * worktrees, or `cwd` itself outside a repository.
 */
function claudeProjectRoot(cwd: string): string {
  const start = realpathSync(cwd);
  for (let dir = start; ; dir = dirname(dir)) {
    const dotGit = join(dir, ".git");
    const stats = statSync(dotGit, { throwIfNoEntry: false });
    if (stats?.isDirectory()) return dir;
    if (stats?.isFile()) {
      const gitDir = resolve(dir, readFileSync(dotGit, "utf8").replace(/^gitdir:/, "").trim());
      const commonDirFile = join(gitDir, "commondir");
      // Only a linked worktree has a commondir file. A submodule has none and is a project of its own.
      if (!existsSync(commonDirFile)) return dir;
      const commonDir = resolve(gitDir, readFileSync(commonDirFile, "utf8").trim());
      return basename(commonDir) === ".git" ? dirname(commonDir) : commonDir;
    }
    if (dirname(dir) === dir) return start;
  }
}

function claudeLocalServers(projects: unknown, cwd: string): unknown {
  if (!isPlainObject(projects)) return undefined;
  const withSlashes = (path: string) => path.split(sep).join("/");
  let root: string;
  try {
    root = withSlashes(claudeProjectRoot(cwd));
  } catch {
    return undefined;
  }
  const project = Object.entries(projects).find(([path]) => withSlashes(path) === root)?.[1];
  return isPlainObject(project) ? project.mcpServers : undefined;
}

function inspectJsonServerEntry(
  client: ClientId,
  scope: InspectedScope,
  path: string,
  serverName: string,
  matchedUrl: string,
  entry: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
): InspectedClientConfig {
  const headers = isPlainObject(entry.headers) ? entry.headers : undefined;
  const authHeader = headers ? findHeaderEntryCaseInsensitive(headers, "authorization") : { found: false as const };
  let authMeta: Pick<InspectedClientConfig, "authMode" | "validEnvRef" | "envVar" | "envVarSet">;
  if (authHeader.found) {
    authMeta = inspectAuthHeaderField(authHeader.value, env);
  } else if (isPlainObject(entry.auth) && typeof entry.auth.provider === "string") {
    authMeta = { authMode: "provider" };
  } else {
    authMeta = { authMode: "oauth" };
  }
  return {
    client,
    scope,
    path,
    serverName,
    url: matchedUrl,
    ...authMeta,
  };
}

function inspectTomlServerEntry(
  scope: InitScope,
  path: string,
  serverName: string,
  matchedUrl: string,
  entry: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
): InspectedClientConfig {
  let authMeta: Pick<InspectedClientConfig, "authMode" | "validEnvRef" | "envVar" | "envVarSet">;
  if (Object.hasOwn(entry, "bearer_token_env_var")) {
    authMeta = inspectEnvRefField(entry.bearer_token_env_var, env);
  } else {
    const envHeaders = isPlainObject(entry.env_http_headers) ? entry.env_http_headers : undefined;
    const envAuthHeader = envHeaders ? findHeaderEntryCaseInsensitive(envHeaders, "authorization") : { found: false as const };
    const httpHeaders = isPlainObject(entry.http_headers) ? entry.http_headers : undefined;
    const httpAuthHeader = httpHeaders ? findHeaderEntryCaseInsensitive(httpHeaders, "authorization") : { found: false as const };
    if (envAuthHeader.found) {
      authMeta = inspectEnvRefField(envAuthHeader.value, env);
    } else if (httpAuthHeader.found) {
      authMeta = inspectAuthHeaderField(httpAuthHeader.value, env);
    } else {
      authMeta = { authMode: "oauth" };
    }
  }
  return {
    client: "codex",
    scope,
    path,
    serverName,
    url: matchedUrl,
    ...authMeta,
  };
}

export function inspectClientConfigs(
  homeDir: string,
  cwd: string,
  targetMcpUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): ClientInspectionReport {
  const configured: InspectedClientConfig[] = [];
  const malformed: MalformedClientConfig[] = [];

  for (const client of ALL_CLIENTS) {
    const meta = CLIENT_METADATA[client];
    const scopes: readonly InitScope[] = ["user", "project"];
    const seenPaths = new Set<string>();
    for (const scope of scopes) {
      const configPath = clientConfigPath(client, scope, homeDir, cwd);
      if (seenPaths.has(configPath)) continue;
      seenPaths.add(configPath);
      if (!existsSync(configPath)) continue;

      let raw: string;
      try {
        raw = readFileSync(configPath, "utf8");
      } catch (error) {
        const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
        malformed.push({
          client,
          scope,
          path: configPath,
          reason: code ? `Unreadable config file (${code})` : "Unreadable config file",
        });
        continue;
      }

      if (meta.format === "json") {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          malformed.push({ client, scope, path: configPath, reason: "Malformed JSON config" });
          continue;
        }
        if (!isPlainObject(parsed)) {
          malformed.push({ client, scope, path: configPath, reason: "Root JSON value is not an object" });
          continue;
        }
        const sources: [InspectedScope, unknown][] = [[scope, parsed.mcpServers]];
        if (client === "claude-code" && scope === "user") {
          sources.push(["local", claudeLocalServers(parsed.projects, cwd)]);
        }
        for (const [foundIn, servers] of sources) {
          if (!isPlainObject(servers)) continue;
          for (const [serverName, value] of Object.entries(servers)) {
            if (!isPlainObject(value) || typeof value.url !== "string") continue;
            const matchedUrl = matchTargetMcpUrl(value.url, targetMcpUrl);
            if (!matchedUrl) continue;
            configured.push(inspectJsonServerEntry(client, foundIn, configPath, serverName, matchedUrl, value, env));
          }
        }
      } else {
        let parsed: unknown;
        try {
          parsed = parseToml(raw);
        } catch {
          malformed.push({ client, scope, path: configPath, reason: "Malformed TOML config" });
          continue;
        }
        if (!isPlainObject(parsed)) {
          malformed.push({ client, scope, path: configPath, reason: "Root TOML document is not a table" });
          continue;
        }
        const servers = isPlainObject(parsed.mcp_servers) ? parsed.mcp_servers : undefined;
        if (!servers) continue;

        for (const [serverName, value] of Object.entries(servers)) {
          if (!isPlainObject(value) || typeof value.url !== "string") continue;
          const matchedUrl = matchTargetMcpUrl(value.url, targetMcpUrl);
          if (!matchedUrl) continue;
          configured.push(inspectTomlServerEntry(scope, configPath, serverName, matchedUrl, value, env));
        }
      }
    }
  }

  return { configured, malformed };
}

import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  fchmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  writeSync,
  type Stats,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { parse as parseYaml } from "yaml";
import { isLoopbackHostname, isPlainObject } from "./mcp-clients.js";

export type SkillLang = "en" | "ko";
export type SkillGroup = "core" | "apps" | "kits";
export type SkillGroupFilter = SkillGroup | "all";
export type SkillAgent = "claude" | "cursor" | "codex" | "pi" | "agents";
export type SkillScope = "user" | "project";

export const DEFAULT_SKILLS_SOURCE_URL =
  "https://codeload.github.com/lusor-ai/skills/tar.gz/refs/heads/main";
export const SKILL_LANG_ENV = "LUSOR_SKILL_LANG";
export const SKILLS_SOURCE_URL_ENV = "LUSOR_SKILLS_SOURCE_URL";

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 10_000;
const MAX_REDIRECTS = 5;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export const SKILLS_USAGE = `lusor skills: list, install, and validate Lusor skills.

Usage:
  lusor skills list [--lang <en|ko>] [--source <dir>] [--group <core|apps|kits|all>] [--json]
  lusor skills install [--lang <en|ko>] [--skill <name>...] [--group <core|apps|kits|all>]
                       [--source <dir>] [--agent <claude|cursor|codex|pi|agents>]
                       [--scope <user|project>] [--target <dir>] [--dry-run] [--json]
  lusor skills validate <path...> [--json]

Options:
  --lang <en|ko>                           Language to list or install (default: en; normalizes en-* and ko-*)
  --group <core|apps|kits|all>             Filter by skill group (default: all)
  --skill <name>                           Install specific skill name (repeatable or comma-separated)
  --source <dir>                           Read skills from a local directory instead of downloading lusor-ai/skills
  --agent <claude|cursor|codex|pi|agents>  Target agent skills directory (default: agents)
  --scope <user|project>                   Install under home directory or current working directory (default: user)
  --target <dir>                           Install into an explicit directory instead of --agent and --scope
  --dry-run                                Preview planned writes and removals without changing disk
  --json                                   Print JSON output (default for all lusor commands)
  -h, --help                               Show this help text

Each installed skill writes one active SKILL.md so your agent never loads two copies of the same instructions.
With --lang ko, SKILL.ko.md installs as SKILL.md (falling back to English SKILL.md if untranslated), translated
references/*.ko.md replace their English twins, and companion JSON, assets, and scripts stay intact.

validate checks local skill folders, SKILL.md files, or parent folders of skills (such as skills/ or
skills-unverified/) against Lusor's documented conventions: YAML front matter, name matching the folder,
description, platform, references/, verification.json, symlink safety, punctuation, and refusal
headings.

Exit codes:
  0  Completed (validate: every listed skill is valid)
  1  Download, install, or validation failed
  2  Request refused (invalid arguments, unknown skill, missing path, or unsafe path)
`;

export class SkillsRefusal extends Error {
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
  }
}

export interface SkillListItem {
  readonly name: string;
  readonly group: SkillGroup;
  readonly description: string;
  readonly language: SkillLang;
  readonly fallback: boolean;
  readonly availableLanguages: readonly SkillLang[];
  readonly platform?: readonly string[];
  readonly capabilities?: readonly string[];
  readonly references: readonly string[];
}

export interface SkillsListReport {
  readonly ok: true;
  readonly action: "list";
  readonly lang: SkillLang;
  readonly group: SkillGroupFilter;
  readonly source: string;
  readonly count: number;
  readonly skills: readonly SkillListItem[];
}

export interface InstalledSkillResult {
  readonly name: string;
  readonly group: SkillGroup;
  readonly targetDir: string;
  readonly language: SkillLang;
  readonly fallback: boolean;
  readonly files: readonly string[];
  readonly removed: readonly string[];
}

export interface SkillsInstallReport {
  readonly ok: true;
  readonly action: "install";
  readonly dryRun: boolean;
  readonly lang: SkillLang;
  readonly group: SkillGroupFilter;
  readonly source: string;
  readonly target: string;
  readonly agent?: SkillAgent;
  readonly scope?: SkillScope;
  readonly count: number;
  readonly installed: readonly InstalledSkillResult[];
}

export interface SkillValidationResult {
  readonly path: string;
  readonly name: string;
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface SkillsValidateReport {
  readonly ok: boolean;
  readonly action: "validate";
  readonly count: number;
  readonly valid: number;
  readonly invalid: number;
  readonly results: readonly SkillValidationResult[];
}

export interface SkillsCommandOverrides {
  readonly homeDir?: string;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
  readonly maxArchiveBytes?: number;
  readonly downloadTimeoutMs?: number;
}

interface ParsedFrontmatter {
  readonly name?: string;
  readonly description?: string;
  readonly platform?: readonly string[];
  readonly capabilities?: readonly string[];
}

interface DiscoveredSkill {
  readonly name: string;
  readonly group: SkillGroup;
  readonly dir: string;
  readonly hasKorean: boolean;
  readonly english: ParsedFrontmatter;
  readonly korean?: ParsedFrontmatter;
  readonly references: readonly string[];
}

interface SourceFileEntry {
  readonly relPath: string;
  readonly absPath: string;
  readonly mode: number;
}

interface PlannedCopy {
  readonly srcPath: string;
  readonly relDest: string;
  readonly destPath: string;
  readonly mode: number;
}

interface PlannedRemoval {
  readonly relDest: string;
  readonly destPath: string;
}

interface PlannedSkillInstall {
  readonly skill: DiscoveredSkill;
  readonly destDir: string;
  readonly language: SkillLang;
  readonly fallback: boolean;
  readonly copies: readonly PlannedCopy[];
  readonly removals: readonly PlannedRemoval[];
}

const SKILLS_FLAGS = {
  lang: { type: "string" },
  group: { type: "string" },
  skill: { type: "string", multiple: true },
  source: { type: "string" },
  agent: { type: "string" },
  scope: { type: "string" },
  target: { type: "string" },
  "dry-run": { type: "boolean" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

type SkillsFlag = keyof typeof SKILLS_FLAGS;
const LIST_ALLOWED_FLAGS: ReadonlySet<SkillsFlag> = new Set(["lang", "group", "source", "json", "help"]);
const INSTALL_ALLOWED_FLAGS: ReadonlySet<SkillsFlag> = new Set([
  "lang",
  "group",
  "skill",
  "source",
  "agent",
  "scope",
  "target",
  "dry-run",
  "json",
  "help",
]);
const VALIDATE_ALLOWED_FLAGS: ReadonlySet<SkillsFlag> = new Set(["json", "help"]);
const SKILL_PLATFORMS = new Set(["android", "ios"]);
const EM_DASH = "\u2014";
const EN_DASH = "\u2013";
const DASH_RE = /[\u2013\u2014]|-{2,}/g;
const HEADING_RE = /^ {0,3}#{1,6}[ \t]/;
const REFUSAL_RE = /\bdo not (?:buy|book|order|ride)\b/i;
const FRONT_MATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function isSkillsFlag(name: string): name is SkillsFlag {
  return Object.hasOwn(SKILLS_FLAGS, name);
}

export function normalizeSkillLang(raw: string): SkillLang | undefined {
  const normalized = raw.trim().toLowerCase();
  if (/^en(?:-[a-z0-9-]+)?$/.test(normalized)) return "en";
  if (/^ko(?:-[a-z0-9-]+)?$/.test(normalized)) return "ko";
  return undefined;
}

export async function withSkillLang<T>(
  lang: SkillLang | undefined,
  fn: () => Promise<T>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<T> {
  if (lang === undefined) return await fn();
  const hadPrev = Object.hasOwn(env, SKILL_LANG_ENV);
  const prevValue = env[SKILL_LANG_ENV];
  env[SKILL_LANG_ENV] = lang;
  try {
    return await fn();
  } finally {
    if (hadPrev && prevValue !== undefined) {
      env[SKILL_LANG_ENV] = prevValue;
    } else {
      delete env[SKILL_LANG_ENV];
    }
  }
}

export function normalizeSkillGroup(raw: string): SkillGroupFilter | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "core" || normalized === "apps" || normalized === "kits" || normalized === "all") {
    return normalized;
  }
  return undefined;
}

export function normalizeSkillAgent(raw: string): SkillAgent | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "claude" || normalized === "claude-code") return "claude";
  if (normalized === "cursor") return "cursor";
  if (normalized === "codex") return "codex";
  if (normalized === "pi") return "pi";
  if (normalized === "agents") return "agents";
  return undefined;
}

export function normalizeSkillScope(raw: string): SkillScope | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "user" || normalized === "project") return normalized;
  return undefined;
}

export function isValidSkillName(name: string): boolean {
  return SKILL_NAME_RE.test(name);
}

export function resolveSkillsTargetDir(options: {
  readonly agent: SkillAgent;
  readonly scope: SkillScope;
  readonly homeDir: string;
  readonly cwd: string;
}): string {
  const base = options.scope === "user" ? options.homeDir : options.cwd;
  switch (options.agent) {
    case "claude":
      return join(base, ".claude", "skills");
    case "cursor":
      return join(base, ".cursor", "skills");
    case "codex":
      return join(base, ".codex", "skills");
    case "pi":
      return options.scope === "user"
        ? join(base, ".pi", "agent", "skills")
        : join(base, ".pi", "skills");
    case "agents":
      return join(base, ".agents", "skills");
    default: {
      const _exhaustive: never = options.agent;
      return _exhaustive;
    }
  }
}

export function sanitizeUrlForDisplay(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.origin === "null") {
      return "<invalid-url>";
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "<invalid-url>";
  }
}

export function validateSkillsSourceUrl(raw: string, label: string = SKILLS_SOURCE_URL_ENV): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new SkillsRefusal("bad_request", `${label} must be a valid https or loopback http URL`);
  }
  if (parsed.username || parsed.password) {
    throw new SkillsRefusal("bad_request", `${label} must not include credentials`);
  }
  if (parsed.protocol === "https:") return parsed;
  if (parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname)) return parsed;
  throw new SkillsRefusal(
    "bad_request",
    `${label} must use https (or http only on loopback hosts)`,
  );
}

function assertNotSymlink(path: string, label: string): Stats | undefined {
  try {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink()) {
      throw new SkillsRefusal("unsafe_path", `refusing symbolic link at ${label}: ${path}`);
    }
    return stats;
  } catch (error) {
    if (error instanceof SkillsRefusal) throw error;
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

function lstatIfExists(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

function normalizeDarwinSystemAlias(resolvedPath: string): string {
  if (process.platform !== "darwin") return resolvedPath;
  for (const [alias, canonical] of [
    ["/tmp", "/private/tmp"],
    ["/var", "/private/var"],
  ] as const) {
    if (resolvedPath !== alias && !resolvedPath.startsWith(`${alias}/`)) continue;
    try {
      if (lstatSync(alias).isSymbolicLink() && realpathSync(alias) === canonical) {
        return `${canonical}${resolvedPath.slice(alias.length)}`;
      }
    } catch {
      return resolvedPath;
    }
  }
  return resolvedPath;
}

function assertPathComponentsNotSymlink(
  targetPath: string,
  label: string,
  anchorDir?: string,
): void {
  const resolvedTarget = resolve(targetPath);
  const root = anchorDir ? resolve(anchorDir) : parse(resolvedTarget).root;
  const rel = relative(root, resolvedTarget);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new SkillsRefusal("unsafe_path", `${label} escapes anchor ${root}: ${resolvedTarget}`);
  }
  if (!rel) {
    const stats = assertNotSymlink(root, label);
    if (stats && !stats.isDirectory()) {
      throw new SkillsRefusal("unsafe_path", `${label} path is not a directory: ${root}`);
    }
    return;
  }
  let current = root;
  for (const segment of rel.split(sep)) {
    if (!segment) continue;
    current = join(current, segment);
    const stats = assertNotSymlink(current, label);
    if (!stats) break;
    if (!stats.isDirectory()) {
      throw new SkillsRefusal("unsafe_path", `${label} path component is not a directory: ${current}`);
    }
  }
}

function resolveConfinedTarget(
  targetDir: string,
  baseDir?: string,
): { readonly targetDir: string; readonly anchorDir: string } {
  if (baseDir !== undefined) {
    const resolvedBase = resolve(baseDir);
    let anchorDir: string;
    try {
      anchorDir = realpathSync(resolvedBase);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        throw new SkillsRefusal("not_found", `base directory not found: ${resolvedBase}`);
      }
      throw error;
    }
    const anchorStats = assertNotSymlink(anchorDir, "target anchor");
    if (!anchorStats || !anchorStats.isDirectory()) {
      throw new SkillsRefusal("unsafe_path", `target base is not a directory: ${anchorDir}`);
    }
    const rel = relative(resolvedBase, resolve(targetDir));
    if (rel.startsWith("..") || isAbsolute(rel)) {
      throw new SkillsRefusal("unsafe_path", `target path escapes base directory: ${targetDir}`);
    }
    const anchoredTarget = rel ? resolve(anchorDir, rel) : anchorDir;
    assertPathComponentsNotSymlink(anchoredTarget, "target", anchorDir);
    return { targetDir: anchoredTarget, anchorDir };
  }

  const normalizedTarget = normalizeDarwinSystemAlias(resolve(targetDir));
  const root = parse(normalizedTarget).root;
  assertPathComponentsNotSymlink(normalizedTarget, "target", root);
  return { targetDir: normalizedTarget, anchorDir: root };
}

function ensureSafeDirectory(dirPath: string, anchorDir: string, label: string): void {
  const resolvedDir = resolve(dirPath);
  const resolvedAnchor = resolve(anchorDir);
  const rel = relative(resolvedAnchor, resolvedDir);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new SkillsRefusal("unsafe_path", `${label} escapes anchor ${resolvedAnchor}: ${resolvedDir}`);
  }
  let current = resolvedAnchor;
  for (const segment of rel.split(sep)) {
    if (!segment) continue;
    current = join(current, segment);
    const existing = assertNotSymlink(current, label);
    if (!existing) {
      try {
        mkdirSync(current);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) {
          throw error;
        }
      }
      const created = assertNotSymlink(current, label);
      if (!created || !created.isDirectory()) {
        throw new SkillsRefusal("unsafe_path", `${label} path component is not a directory: ${current}`);
      }
    } else if (!existing.isDirectory()) {
      throw new SkillsRefusal("unsafe_path", `${label} path component is not a directory: ${current}`);
    }
  }
}

// INVARIANT: write to a fresh O_EXCL sibling temp file and rename so existing hard-linked destinations are replaced, never mutated.
function writeFileAtomically(
  destPath: string,
  content: Uint8Array,
  mode: number,
  label: string,
): void {
  const existing = assertNotSymlink(destPath, label);
  if (existing && !existing.isFile()) {
    throw new SkillsRefusal("unsafe_path", `refusing non-regular entry at ${label}: ${destPath}`);
  }

  const isExecutable = (mode & 0o111) !== 0;
  const fileMode = isExecutable ? (mode & 0o777) : 0o644;
  const tmpPath = join(
    dirname(destPath),
    `.lusor-tmp-${process.pid}-${randomBytes(8).toString("hex")}`,
  );
  let fd: number | undefined;
  try {
    fd = openSync(
      tmpPath,
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
      fileMode,
    );
    let written = 0;
    while (written < content.byteLength) {
      written += writeSync(fd, content, written, content.byteLength - written);
    }
    if (isExecutable) {
      fchmodSync(fd, fileMode);
    }
    closeSync(fd);
    fd = undefined;

    const preRename = assertNotSymlink(destPath, label);
    if (preRename && !preRename.isFile()) {
      throw new SkillsRefusal("unsafe_path", `refusing non-regular entry at ${label}: ${destPath}`);
    }
    renameSync(tmpPath, destPath);
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {}
    }
    try {
      unlinkSync(tmpPath);
    } catch {}
    throw error;
  }
}

function assertDirectoryNoSymlinks(dirPath: string, label: string): void {
  const stats = assertNotSymlink(dirPath, label);
  if (!stats) return;
  if (!stats.isDirectory()) {
    throw new SkillsRefusal("unsafe_path", `expected directory at ${label}: ${dirPath}`);
  }
  for (const entry of readdirSync(dirPath)) {
    const child = join(dirPath, entry);
    const childStats = assertNotSymlink(child, label);
    if (!childStats) continue;
    if (childStats.isDirectory()) {
      assertDirectoryNoSymlinks(child, label);
    } else if (!childStats.isFile()) {
      throw new SkillsRefusal("unsafe_path", `refusing non-regular entry at ${label}: ${child}`);
    }
  }
}

function parseOctalOrBase256(buf: Uint8Array, offset: number, length: number): number {
  const first = buf[offset];
  if (first !== undefined && (first & 0x80) !== 0) {
    let value = first & 0x7f;
    for (let i = 1; i < length; i += 1) {
      value = value * 256 + (buf[offset + i] ?? 0);
    }
    return value;
  }
  const raw = Buffer.from(buf.subarray(offset, offset + length))
    .toString("ascii")
    .replace(/\0.*$/, "")
    .trim();
  if (!raw) return 0;
  if (!/^[0-7]+$/.test(raw)) {
    throw new SkillsRefusal("unsafe_archive", `invalid tar octal field: ${raw}`);
  }
  return Number.parseInt(raw, 8);
}

function readTarString(buf: Uint8Array, offset: number, length: number): string {
  let end = offset;
  const limit = offset + length;
  while (end < limit && buf[end] !== 0) end += 1;
  return Buffer.from(buf.subarray(offset, end)).toString("utf8");
}

function isAllZeroBlock(buf: Uint8Array, offset: number): boolean {
  for (let i = offset; i < offset + 512; i += 1) {
    if (buf[i] !== 0) return false;
  }
  return true;
}

function parsePaxRecords(payload: Uint8Array): Map<string, string> {
  const text = Buffer.from(payload).toString("utf8");
  const records = new Map<string, string>();
  let cursor = 0;
  while (cursor < text.length) {
    const space = text.indexOf(" ", cursor);
    if (space < 0) break;
    const len = Number.parseInt(text.slice(cursor, space), 10);
    if (!Number.isFinite(len) || len <= 0) break;
    const recordEnd = cursor + len;
    const body = text.slice(space + 1, recordEnd).replace(/\n$/, "");
    const eq = body.indexOf("=");
    if (eq > 0) {
      records.set(body.slice(0, eq), body.slice(eq + 1));
    }
    cursor = recordEnd;
  }
  return records;
}

function sanitizeTarEntryPath(rawPath: string): string {
  if (!rawPath || rawPath.includes("\0")) {
    throw new SkillsRefusal("unsafe_archive", "archive contains an empty or NUL-byte entry path");
  }
  if (rawPath.startsWith("/") || rawPath.startsWith("\\") || /^[A-Za-z]:/.test(rawPath)) {
    throw new SkillsRefusal("unsafe_archive", `archive contains absolute path: ${rawPath}`);
  }
  if (rawPath.includes("\\")) {
    throw new SkillsRefusal("unsafe_archive", `archive contains backslash path: ${rawPath}`);
  }
  const stripped = rawPath.replace(/\/+$/, "");
  const segments = stripped.split("/").filter((seg, idx) => !(idx === 0 && seg === "."));
  const cleaned: string[] = [];
  for (const segment of segments) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      throw new SkillsRefusal("unsafe_archive", `archive contains path traversal: ${rawPath}`);
    }
    cleaned.push(segment);
  }
  return cleaned.join("/");
}

type TarEntry =
  | { readonly kind: "dir"; readonly path: string }
  | { readonly kind: "file"; readonly path: string; readonly mode: number; readonly content: Uint8Array };

// INVARIANT: inspect every entry before writing anything to disk so unsafe archives leave zero files behind.
export function extractTarGzSafely(archiveBytes: Uint8Array, destDir: string): void {
  let tar: Uint8Array;
  try {
    tar = gunzipSync(archiveBytes, { maxOutputLength: MAX_EXTRACTED_BYTES });
  } catch (error) {
    throw new SkillsRefusal(
      "unsafe_archive",
      `failed to decompress skills archive: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (tar.length < 512 || tar.length % 512 !== 0) {
    throw new SkillsRefusal("unsafe_archive", "skills archive is truncated or not a valid tar stream");
  }

  const entries: TarEntry[] = [];
  let offset = 0;
  let totalExtracted = 0;
  let pendingLongName: string | undefined;
  let pendingPax: Map<string, string> | undefined;

  while (offset + 512 <= tar.length) {
    if (isAllZeroBlock(tar, offset)) {
      offset += 512;
      if (offset + 512 <= tar.length && isAllZeroBlock(tar, offset)) break;
      continue;
    }

    const rawName = readTarString(tar, offset, 100);
    const mode = parseOctalOrBase256(tar, offset + 100, 8);
    let size = parseOctalOrBase256(tar, offset + 124, 12);
    const typeCode = tar[offset + 156] ?? 0;
    const typeFlag = typeCode === 0 ? "\0" : String.fromCharCode(typeCode);
    const magic = readTarString(tar, offset + 257, 6);
    const prefix = magic.startsWith("ustar") ? readTarString(tar, offset + 345, 155) : "";

    const paxSize = pendingPax?.get("size");
    if (paxSize !== undefined && /^\d+$/.test(paxSize)) {
      size = Number.parseInt(paxSize, 10);
    }

    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) {
      throw new SkillsRefusal("unsafe_archive", "skills archive entry extends past end of stream");
    }
    const payload = tar.subarray(dataStart, dataEnd);
    const paddedBlocks = Math.ceil(size / 512) * 512;
    offset = dataStart + paddedBlocks;

    if (typeFlag === "x") {
      pendingPax = parsePaxRecords(payload);
      continue;
    }
    if (typeFlag === "g") {
      continue;
    }
    if (typeFlag === "L") {
      pendingLongName = Buffer.from(payload).toString("utf8").replace(/\0.*$/, "");
      continue;
    }

    const fullRawName =
      pendingPax?.get("path") ??
      pendingLongName ??
      (prefix ? `${prefix}/${rawName}` : rawName);
    pendingLongName = undefined;
    pendingPax = undefined;

    if (typeFlag === "2") {
      throw new SkillsRefusal("unsafe_archive", `archive contains symbolic link: ${fullRawName}`);
    }
    if (typeFlag === "1") {
      throw new SkillsRefusal("unsafe_archive", `archive contains hard link: ${fullRawName}`);
    }
    if (typeFlag !== "0" && typeFlag !== "\0" && typeFlag !== "5") {
      throw new SkillsRefusal(
        "unsafe_archive",
        `archive contains unsupported entry type "${typeFlag}": ${fullRawName}`,
      );
    }

    const safePath = sanitizeTarEntryPath(fullRawName);
    if (!safePath) continue;

    entries.push(
      typeFlag === "5"
        ? { kind: "dir", path: safePath }
        : { kind: "file", path: safePath, mode, content: payload },
    );

    if (entries.length > MAX_ARCHIVE_ENTRIES) {
      throw new SkillsRefusal("unsafe_archive", `archive exceeds ${MAX_ARCHIVE_ENTRIES} entries`);
    }
    totalExtracted += payload.length;
    if (totalExtracted > MAX_EXTRACTED_BYTES) {
      throw new SkillsRefusal("unsafe_archive", "archive exceeds maximum extracted size");
    }
  }

  const rootResolved = resolve(destDir);
  for (const entry of entries) {
    const outPath = resolve(rootResolved, entry.path);
    if (outPath !== rootResolved && !outPath.startsWith(`${rootResolved}${sep}`)) {
      throw new SkillsRefusal("unsafe_archive", `archive entry escapes destination: ${entry.path}`);
    }
    if (entry.kind === "dir") {
      mkdirSync(outPath, { recursive: true });
    } else {
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, entry.content);
      if ((entry.mode & 0o111) !== 0) {
        chmodSync(outPath, entry.mode & 0o777);
      }
    }
  }
}

function sanitizeErrorDetail(error: unknown, rawUrl: string, displayUrl: string): string {
  let detail = error instanceof Error ? error.message : String(error);
  if (rawUrl && detail.includes(rawUrl)) {
    detail = detail.split(rawUrl).join(displayUrl);
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.search && detail.includes(parsed.search)) {
      detail = detail.split(parsed.search).join("");
    }
    if (parsed.hash && detail.includes(parsed.hash)) {
      detail = detail.split(parsed.hash).join("");
    }
  } catch {}
  return detail;
}

async function readBoundedResponseBody(
  response: Response,
  maxBytes: number,
  controller: AbortController,
  rawUrl: string,
  displayUrl: string,
): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new SkillsRefusal("unsafe_archive", `skills archive exceeds ${maxBytes} bytes`);
    }
  }

  if (!response.body) {
    return new Uint8Array(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  const onAbort = () => {
    void reader.cancel(controller.signal.reason).catch(() => {});
  };
  if (controller.signal.aborted) {
    onAbort();
    reader.releaseLock();
    throw new Error(
      `download_failed: could not read ${displayUrl}: ${sanitizeErrorDetail(controller.signal.reason, rawUrl, displayUrl)}`,
    );
  }
  controller.signal.addEventListener("abort", onAbort, { once: true });

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        controller.abort();
        await reader.cancel().catch(() => {});
        throw new SkillsRefusal("unsafe_archive", `skills archive exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
    if (controller.signal.aborted) {
      throw new Error(
        `download_failed: could not read ${displayUrl}: ${sanitizeErrorDetail(controller.signal.reason, rawUrl, displayUrl)}`,
      );
    }
  } catch (error) {
    if (error instanceof SkillsRefusal) throw error;
    if (error instanceof Error && error.message.startsWith("download_failed:")) throw error;
    throw new Error(
      `download_failed: could not read ${displayUrl}: ${sanitizeErrorDetail(error, rawUrl, displayUrl)}`,
    );
  } finally {
    controller.signal.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }

  const buffer = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

async function fetchArchiveBytes(
  url: URL,
  fetchImpl: typeof fetch,
  maxBytes: number,
  timeoutMs: number,
): Promise<Uint8Array> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    let currentUrl = url;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const rawUrl = currentUrl.toString();
      const displayUrl = sanitizeUrlForDisplay(rawUrl);
      let response: Response;
      try {
        response = await fetchImpl(rawUrl, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: { "user-agent": "lusor-cli" },
        });
      } catch (error) {
        throw new Error(
          `download_failed: could not fetch ${displayUrl}: ${sanitizeErrorDetail(error, rawUrl, displayUrl)}`,
        );
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get("location")?.trim();
        await response.body?.cancel().catch(() => {});
        if (!location) {
          throw new Error(
            `download_failed: ${displayUrl} returned HTTP ${response.status} without a Location header`,
          );
        }
        if (redirects === MAX_REDIRECTS) {
          throw new SkillsRefusal(
            "bad_request",
            `too many redirects (max ${MAX_REDIRECTS}) while fetching ${displayUrl}`,
          );
        }
        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          throw new SkillsRefusal("bad_request", `invalid redirect target from ${displayUrl}`);
        }
        currentUrl = validateSkillsSourceUrl(nextUrl.toString(), "redirect URL");
        continue;
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`download_failed: ${displayUrl} returned HTTP ${response.status}`);
      }

      if (response.url) {
        validateSkillsSourceUrl(response.url, "redirect URL");
      }

      return await readBoundedResponseBody(response, maxBytes, controller, rawUrl, displayUrl);
    }

    throw new SkillsRefusal(
      "bad_request",
      `too many redirects (max ${MAX_REDIRECTS}) while fetching ${sanitizeUrlForDisplay(url.toString())}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function downloadSkillsArchive(
  url: URL,
  fetchImpl: typeof fetch,
  options: { readonly maxArchiveBytes?: number; readonly downloadTimeoutMs?: number } = {},
): Promise<{ readonly dir: string; readonly cleanup: () => void }> {
  const maxBytes = options.maxArchiveBytes ?? MAX_ARCHIVE_BYTES;
  const timeoutMs = options.downloadTimeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const buffer = await fetchArchiveBytes(url, fetchImpl, maxBytes, timeoutMs);

  const tempRoot = mkdtempSync(join(tmpdir(), "lusor-skills-"));
  const cleanup = () => rmSync(tempRoot, { recursive: true, force: true });
  try {
    extractTarGzSafely(buffer, tempRoot);
    return { dir: unwrapSingleRootDir(tempRoot), cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function unwrapSingleRootDir(dir: string): string {
  const children = readdirSync(dir);
  if (children.length !== 1) return dir;
  const only = children[0];
  if (!only) return dir;
  const candidate = join(dir, only);
  const stats = assertNotSymlink(candidate, "archive root");
  if (stats?.isDirectory() && !hasSkillMd(candidate)) {
    return candidate;
  }
  return dir;
}

function hasSkillMd(dir: string): boolean {
  const stats = assertNotSymlink(join(dir, "SKILL.md"), "source skill");
  return stats?.isFile() === true;
}

function parseFrontmatter(filePath: string): ParsedFrontmatter {
  const text = readFileSync(filePath, "utf8");
  const match = FRONT_MATTER_RE.exec(text);
  if (!match) return {};
  const rawYaml = match[1] ?? "";
  let parsed: unknown;
  try {
    parsed = parseYaml(rawYaml);
  } catch {
    return {};
  }
  if (!isPlainObject(parsed)) return {};
  const name = typeof parsed.name === "string" ? parsed.name.trim() : undefined;
  const description = typeof parsed.description === "string" ? parsed.description.trim() : undefined;
  let platform: string[] | undefined;
  if (typeof parsed.platform === "string" && parsed.platform.trim()) {
    platform = [parsed.platform.trim()];
  } else if (Array.isArray(parsed.platform)) {
    const items = parsed.platform.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (items.length > 0) platform = items.map((item) => item.trim());
  }
  let capabilities: string[] | undefined;
  if (Array.isArray(parsed.capabilities)) {
    const items = parsed.capabilities.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (items.length > 0) capabilities = items.map((item) => item.trim());
  }
  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    ...(platform ? { platform } : {}),
    ...(capabilities ? { capabilities } : {}),
  };
}

function collectSourceFiles(rootDir: string, currentDir = rootDir): SourceFileEntry[] {
  const entries: SourceFileEntry[] = [];
  for (const name of readdirSync(currentDir).sort()) {
    const absPath = join(currentDir, name);
    const stats = assertNotSymlink(absPath, "source skill");
    if (!stats) continue;
    if (stats.isDirectory()) {
      entries.push(...collectSourceFiles(rootDir, absPath));
    } else if (stats.isFile()) {
      const relPath = relative(rootDir, absPath).split(sep).join("/");
      entries.push({ relPath, absPath, mode: stats.mode & 0o777 });
    } else {
      throw new SkillsRefusal("unsafe_path", `refusing non-regular entry in source: ${absPath}`);
    }
  }
  return entries;
}

function scanGroupDir(groupDir: string, group: SkillGroup): DiscoveredSkill[] {
  const stats = assertNotSymlink(groupDir, `source ${group}`);
  if (!stats || !stats.isDirectory()) return [];

  const found: DiscoveredSkill[] = [];
  for (const entry of readdirSync(groupDir).sort()) {
    const skillDir = join(groupDir, entry);
    const skillStats = assertNotSymlink(skillDir, `source ${group}`);
    if (!skillStats || !skillStats.isDirectory()) continue;

    const skillMdStats = assertNotSymlink(join(skillDir, "SKILL.md"), `source ${group}/${entry}`);
    if (!skillMdStats || !skillMdStats.isFile()) continue;

    if (!isValidSkillName(entry)) {
      throw new SkillsRefusal(
        "unsafe_path",
        `invalid skill folder name "${entry}" in ${groupDir}; must match ${SKILL_NAME_RE.source}`,
      );
    }

    assertDirectoryNoSymlinks(skillDir, `source skill ${entry}`);

    const skillKoPath = join(skillDir, "SKILL.ko.md");
    const skillKoStats = assertNotSymlink(skillKoPath, `source ${group}/${entry}`);
    const hasKorean = skillKoStats?.isFile() === true;

    const english = parseFrontmatter(join(skillDir, "SKILL.md"));
    const korean = hasKorean ? parseFrontmatter(skillKoPath) : undefined;

    const refsDir = join(skillDir, "references");
    const refsStats = assertNotSymlink(refsDir, `source ${group}/${entry}/references`);
    const references: string[] = [];
    if (refsStats?.isDirectory()) {
      for (const refFile of collectSourceFiles(refsDir)) {
        if (refFile.relPath.endsWith(".md")) {
          references.push(refFile.relPath);
        }
      }
    }

    found.push({
      name: entry,
      group,
      dir: skillDir,
      hasKorean,
      english,
      ...(korean ? { korean } : {}),
      references,
    });
  }
  return found;
}

function isNonSkillDirectory(dir: string): boolean {
  const stats = assertNotSymlink(dir, "source layout");
  return stats?.isDirectory() === true && !hasSkillMd(dir);
}

export function discoverSkillsFromDir(sourceDir: string): DiscoveredSkill[] {
  const rootStats = assertNotSymlink(sourceDir, "source");
  if (!rootStats || !rootStats.isDirectory()) {
    throw new SkillsRefusal("not_found", `skills source directory not found: ${sourceDir}`);
  }

  const skillsSubdir = join(sourceDir, "skills");
  const isCatalogLayout =
    isNonSkillDirectory(join(skillsSubdir, "core")) ||
    isNonSkillDirectory(join(skillsSubdir, "apps")) ||
    isNonSkillDirectory(join(skillsSubdir, "kits"));

  let discovered: DiscoveredSkill[] = [];

  if (isCatalogLayout) {
    assertNotSymlink(skillsSubdir, "source skills");
    discovered = [
      ...scanGroupDir(join(skillsSubdir, "core"), "core"),
      ...scanGroupDir(join(skillsSubdir, "apps"), "apps"),
      ...scanGroupDir(join(skillsSubdir, "kits"), "kits"),
    ];
  } else {
    const coreDir = join(sourceDir, "plugins", "lusor", "skills");
    const kitsDir = join(sourceDir, "kits");
    const pluginsDir = join(sourceDir, "plugins");
    const pluginsLusorDir = join(sourceDir, "plugins", "lusor");
    if (assertNotSymlink(pluginsDir, "source plugins")?.isDirectory()) {
      assertNotSymlink(pluginsLusorDir, "source plugins/lusor");
    }
    const isRepoLayout =
      isNonSkillDirectory(coreDir) ||
      isNonSkillDirectory(skillsSubdir) ||
      isNonSkillDirectory(kitsDir);

    if (isRepoLayout) {
      discovered = [
        ...scanGroupDir(coreDir, "core"),
        ...scanGroupDir(skillsSubdir, "apps"),
        ...scanGroupDir(kitsDir, "kits"),
      ];
    } else {
      const folderName = basename(sourceDir).toLowerCase();
      const flatGroup: SkillGroup =
        folderName === "core" ? "core" : folderName === "kits" ? "kits" : "apps";
      discovered = scanGroupDir(sourceDir, flatGroup);
    }
  }

  const seen = new Map<string, SkillGroup>();
  for (const skill of discovered) {
    const existing = seen.get(skill.name);
    if (existing) {
      throw new SkillsRefusal(
        "bad_request",
        `duplicate skill "${skill.name}" found in both ${existing} and ${skill.group}`,
      );
    }
    seen.set(skill.name, skill.group);
  }

  return discovered.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

function collectExistingFiles(rootDir: string, currentDir = rootDir): string[] {
  const stats = assertNotSymlink(currentDir, "target");
  if (!stats || !stats.isDirectory()) return [];
  const relPaths: string[] = [];
  for (const entry of readdirSync(currentDir).sort()) {
    const absPath = join(currentDir, entry);
    const childStats = assertNotSymlink(absPath, "target");
    if (!childStats) continue;
    if (childStats.isDirectory()) {
      relPaths.push(...collectExistingFiles(rootDir, absPath));
    } else if (childStats.isFile()) {
      relPaths.push(relative(rootDir, absPath).split(sep).join("/"));
    } else {
      throw new SkillsRefusal("unsafe_path", `refusing non-regular entry in target: ${absPath}`);
    }
  }
  return relPaths;
}

function planSkillInstall(
  skill: DiscoveredSkill,
  targetRoot: string,
  lang: SkillLang,
): PlannedSkillInstall {
  if (!isValidSkillName(skill.name)) {
    throw new SkillsRefusal("unsafe_path", `invalid skill name: ${skill.name}`);
  }
  const resolvedTarget = resolve(targetRoot);
  const destDir = resolve(resolvedTarget, skill.name);
  if (dirname(destDir) !== resolvedTarget || basename(destDir) !== skill.name) {
    throw new SkillsRefusal("unsafe_path", `skill target escapes destination: ${skill.name}`);
  }

  const destStats = assertNotSymlink(destDir, `target skill ${skill.name}`);
  if (destStats && !destStats.isDirectory()) {
    throw new SkillsRefusal("unsafe_path", `target skill path is not a directory: ${destDir}`);
  }
  const existingFiles = destStats ? collectExistingFiles(destDir) : [];

  const sourceFiles = collectSourceFiles(skill.dir);
  const useKoreanSkill = lang === "ko" && skill.hasKorean;
  const effectiveLang: SkillLang = useKoreanSkill ? "ko" : "en";
  const fallback = lang === "ko" && !skill.hasKorean;

  const koTwinBases = new Set<string>();
  for (const file of sourceFiles) {
    if (file.relPath === "SKILL.ko.md") continue;
    if (file.relPath.endsWith(".ko.md")) {
      koTwinBases.add(file.relPath.slice(0, -".ko.md".length));
    }
  }

  const copies: PlannedCopy[] = [];
  const plannedDestRelPaths = new Set<string>();

  for (const file of sourceFiles) {
    if (file.relPath === "SKILL.md") {
      if (!useKoreanSkill) {
        copies.push({
          srcPath: file.absPath,
          relDest: "SKILL.md",
          destPath: join(destDir, "SKILL.md"),
          mode: file.mode,
        });
        plannedDestRelPaths.add("SKILL.md");
      }
      continue;
    }

    if (file.relPath === "SKILL.ko.md") {
      if (useKoreanSkill) {
        copies.push({
          srcPath: file.absPath,
          relDest: "SKILL.md",
          destPath: join(destDir, "SKILL.md"),
          mode: file.mode,
        });
        plannedDestRelPaths.add("SKILL.md");
      }
      continue;
    }

    if (effectiveLang === "en") {
      if (file.relPath.endsWith(".ko.md")) continue;
    } else {
      if (file.relPath.endsWith(".md") && !file.relPath.endsWith(".ko.md")) {
        const base = file.relPath.slice(0, -".md".length);
        if (koTwinBases.has(base)) continue;
      }
    }

    copies.push({
      srcPath: file.absPath,
      relDest: file.relPath,
      destPath: join(destDir, file.relPath),
      mode: file.mode,
    });
    plannedDestRelPaths.add(file.relPath);
  }

  const removals: PlannedRemoval[] = [];
  for (const existingRel of existingFiles) {
    if (plannedDestRelPaths.has(existingRel)) continue;
    const isStaleSkillKo = existingRel === "SKILL.ko.md";
    const isStaleKoFileInEn = effectiveLang === "en" && existingRel.endsWith(".ko.md");
    const isStaleEnTwinInKo =
      effectiveLang === "ko" &&
      existingRel.endsWith(".md") &&
      !existingRel.endsWith(".ko.md") &&
      koTwinBases.has(existingRel.slice(0, -".md".length));

    if (isStaleSkillKo || isStaleKoFileInEn || isStaleEnTwinInKo) {
      removals.push({
        relDest: existingRel,
        destPath: join(destDir, existingRel),
      });
    }
  }

  copies.sort((a, b) => a.relDest.localeCompare(b.relDest));
  removals.sort((a, b) => a.relDest.localeCompare(b.relDest));

  return {
    skill,
    destDir,
    language: effectiveLang,
    fallback,
    copies,
    removals,
  };
}

function executeSkillInstallPlan(
  plan: PlannedSkillInstall,
  anchorDir: string,
  dryRun: boolean,
): InstalledSkillResult {
  if (!dryRun) {
    ensureSafeDirectory(plan.destDir, anchorDir, `target skill ${plan.skill.name}`);
    for (const copy of plan.copies) {
      const parentDir = dirname(copy.destPath);
      ensureSafeDirectory(parentDir, plan.destDir, `target directory for ${copy.relDest}`);
      const content = readFileSync(copy.srcPath);
      writeFileAtomically(copy.destPath, content, copy.mode, `target file ${copy.relDest}`);
    }
    for (const removal of plan.removals) {
      assertPathComponentsNotSymlink(dirname(removal.destPath), `stale directory for ${removal.relDest}`, plan.destDir);
      assertNotSymlink(removal.destPath, `stale file ${removal.relDest}`);
      unlinkSync(removal.destPath);
    }
  }

  return {
    name: plan.skill.name,
    group: plan.skill.group,
    targetDir: plan.destDir,
    language: plan.language,
    fallback: plan.fallback,
    files: plan.copies.map((c) => c.relDest),
    removed: plan.removals.map((r) => r.relDest),
  };
}

function filterSkills(
  allSkills: readonly DiscoveredSkill[],
  group: SkillGroupFilter,
  requestedNames: readonly string[],
): DiscoveredSkill[] {
  const inGroup = group === "all" ? [...allSkills] : allSkills.filter((skill) => skill.group === group);
  if (requestedNames.length === 0) return inGroup;

  const byName = new Map(inGroup.map((skill) => [skill.name, skill]));
  const missing: string[] = [];
  const selected: DiscoveredSkill[] = [];
  const seen = new Set<string>();

  for (const name of requestedNames) {
    if (seen.has(name)) continue;
    seen.add(name);
    const match = byName.get(name);
    if (!match) {
      missing.push(name);
    } else {
      selected.push(match);
    }
  }

  if (missing.length > 0) {
    const scopeHint = group === "all" ? "" : ` in group "${group}"`;
    throw new SkillsRefusal("not_found", `skill not found${scopeHint}: ${missing.join(", ")}`);
  }

  return selected;
}

function parseSkillNames(rawValues: readonly string[]): string[] {
  const names: string[] = [];
  for (const raw of rawValues) {
    const parts = raw.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) {
      throw new SkillsRefusal("bad_request", "--skill needs a non-empty skill name");
    }
    for (const part of parts) {
      if (!isValidSkillName(part)) {
        throw new SkillsRefusal(
          "bad_request",
          `invalid --skill name "${part}"; use lowercase letters, digits, and hyphens`,
        );
      }
      names.push(part);
    }
  }
  return names;
}

function selectReferencesForLang(references: readonly string[], lang: SkillLang): string[] {
  if (lang === "en") {
    return references.filter((ref) => !ref.endsWith(".ko.md"));
  }
  const koBases = new Set(
    references
      .filter((ref) => ref.endsWith(".ko.md"))
      .map((ref) => ref.slice(0, -".ko.md".length)),
  );
  return references.filter((ref) => {
    if (ref.endsWith(".ko.md")) return true;
    if (ref.endsWith(".md")) {
      return !koBases.has(ref.slice(0, -".md".length));
    }
    return true;
  });
}

function toSkillListItem(skill: DiscoveredSkill, lang: SkillLang): SkillListItem {
  const useKorean = lang === "ko" && skill.hasKorean;
  const effectiveLang: SkillLang = useKorean ? "ko" : "en";
  const active = useKorean && skill.korean ? skill.korean : skill.english;
  const availableLanguages: SkillLang[] = skill.hasKorean ? ["en", "ko"] : ["en"];
  return {
    name: skill.name,
    group: skill.group,
    description: active.description ?? skill.english.description ?? "",
    language: effectiveLang,
    fallback: lang === "ko" && !skill.hasKorean,
    availableLanguages,
    ...(skill.english.platform ? { platform: skill.english.platform } : {}),
    ...(skill.english.capabilities ? { capabilities: skill.english.capabilities } : {}),
    references: selectReferencesForLang(skill.references, effectiveLang),
  };
}

function printJson(body: unknown): void {
  process.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
}

function isLineStart(text: string, index: number): boolean {
  return index === 0 || text[index - 1] === "\n";
}

function readFenceOpen(text: string, index: number): { readonly closeMarker: string; readonly length: number } | undefined {
  if (!isLineStart(text, index)) return undefined;
  let i = index;
  let spaces = 0;
  while (spaces < 3 && text[i] === " ") {
    spaces += 1;
    i += 1;
  }
  const ch = text[i];
  if (ch !== "`" && ch !== "~") return undefined;
  let count = 0;
  while (text[i + count] === ch) count += 1;
  if (count < 3) return undefined;
  let j = i + count;
  while (j < text.length && text[j] !== "\n") j += 1;
  if (text[j] === "\n") j += 1;
  return { closeMarker: ch.repeat(count), length: j - index };
}

function readFenceClose(text: string, index: number, marker: string): number | undefined {
  if (!isLineStart(text, index)) return undefined;
  const ch = marker[0];
  if (ch === undefined) return undefined;
  let i = index;
  let spaces = 0;
  while (spaces < 3 && text[i] === " ") {
    spaces += 1;
    i += 1;
  }
  let count = 0;
  while (text[i + count] === ch) count += 1;
  if (count < marker.length) return undefined;
  let j = i + count;
  while (j < text.length && (text[j] === " " || text[j] === "\t")) j += 1;
  if (j < text.length && text[j] !== "\n") return undefined;
  if (text[j] === "\n") j += 1;
  return j - index;
}

function readInlineCode(text: string, index: number): number | undefined {
  if (text[index] !== "`") return undefined;
  let ticks = 0;
  while (text[index + ticks] === "`") ticks += 1;
  let i = index + ticks;
  while (i < text.length) {
    if (text[i] !== "`") {
      i += 1;
      continue;
    }
    let n = 0;
    while (text[i + n] === "`") n += 1;
    if (n === ticks) return i + n - index;
    i += n;
  }
  return undefined;
}

function skipFenceIfOpen(text: string, index: number): number | undefined {
  const open = readFenceOpen(text, index);
  if (!open) return undefined;
  let i = index + open.length;
  while (i < text.length) {
    const close = readFenceClose(text, i, open.closeMarker);
    if (close !== undefined) return i + close;
    const nl = text.indexOf("\n", i);
    i = nl < 0 ? text.length : nl + 1;
  }
  return text.length;
}

function frontMatterSpan(
  text: string,
): { readonly yaml: string; readonly yamlStart: number; readonly end: number } | undefined {
  const match = FRONT_MATTER_RE.exec(text);
  if (!match) return undefined;
  return { yaml: match[1] ?? "", yamlStart: text.indexOf("\n") + 1, end: match[0].length };
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

/**
 * Mirrors the repository's skill rules: em dashes, en dashes and runs of two or more hyphens are
 * rejected everywhere, including flags, code and table separators. Only the front matter `---`
 * delimiters are exempt. Each kind is reported once per line.
 */
function collectDashIssues(text: string, label: string): string[] {
  const issues = new Set<string>();
  const span = frontMatterSpan(text);
  const yamlEnd = span ? span.yamlStart + span.yaml.length : 0;
  for (const match of text.matchAll(DASH_RE)) {
    const index = match.index;
    const inDelimiter = span !== undefined && (index < span.yamlStart || (index >= yamlEnd && index < span.end));
    if (inDelimiter && match[0] === "---") continue;
    const at = `${label}:${lineNumberAt(text, index)}`;
    if (match[0] === EM_DASH) {
      issues.add(`${at} contains an em dash (U+2014); use a comma, a colon or a separate sentence`);
    } else if (match[0] === EN_DASH) {
      issues.add(`${at} contains an en dash (U+2013); use a comma, a colon or a separate sentence`);
    } else {
      issues.add(`${at} contains a double hyphen, which skills cannot use anywhere, including flags and code`);
    }
  }
  return [...issues];
}

function collectRefusalHeadingIssues(text: string, label: string, start: number): string[] {
  const issues: string[] = [];
  let i = start;
  while (i < text.length) {
    const fenceEnd = skipFenceIfOpen(text, i);
    if (fenceEnd !== undefined) {
      i = fenceEnd;
      continue;
    }
    const nl = text.indexOf("\n", i);
    const lineEnd = nl < 0 ? text.length : nl;
    const line = text.slice(i, lineEnd);
    if (HEADING_RE.test(line) && REFUSAL_RE.test(line) && !/\bunless explicitly asked\b/i.test(line)) {
      issues.push(`${label}:${lineNumberAt(text, i)} refusal heading must include "unless explicitly asked"`);
    }
    i = lineEnd + 1;
  }
  return issues;
}

function collectNonCodeSegments(text: string, start: number): Array<{ readonly text: string; readonly offset: number }> {
  const segments: Array<{ readonly text: string; readonly offset: number }> = [];
  let i = start;
  let segStart = start;
  const flush = (end: number) => {
    if (end > segStart) segments.push({ text: text.slice(segStart, end), offset: segStart });
  };
  while (i < text.length) {
    const fenceEnd = skipFenceIfOpen(text, i);
    if (fenceEnd !== undefined) {
      flush(i);
      i = fenceEnd;
      segStart = i;
      continue;
    }
    const codeLen = readInlineCode(text, i);
    if (codeLen !== undefined) {
      flush(i);
      i += codeLen;
      segStart = i;
      continue;
    }
    i += 1;
  }
  flush(text.length);
  return segments;
}

function normalizeReferenceHref(raw: string): string | undefined {
  const stripped = (raw.split("#")[0] ?? "").split("?")[0]?.trim() ?? "";
  const unangled = stripped.startsWith("<") && stripped.endsWith(">") ? stripped.slice(1, -1).trim() : stripped;
  if (!unangled || /^[a-z][a-z0-9+.-]*:/i.test(unangled)) return undefined;
  let href = unangled.replace(/\\/g, "/");
  if (href.startsWith("./")) href = href.slice(2);
  if (!href.startsWith("references/")) return undefined;
  return href;
}

function collectReferenceLinks(text: string, start: number): Set<string> {
  const linked = new Set<string>();
  for (const segment of collectNonCodeSegments(text, start)) {
    const linkRe = /\[(?:[^\]]*)\]\(([^)]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = linkRe.exec(segment.text)) !== null) {
      const href = normalizeReferenceHref(match[1] ?? "");
      if (href) linked.add(href);
    }
  }
  return linked;
}

function confinedRelPath(skillDir: string, rel: string): string | undefined {
  const parts = rel.split("/").filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === "." || part === "..")) return undefined;
  const abs = resolve(skillDir, ...parts);
  const root = resolve(skillDir);
  if (abs !== root && !abs.startsWith(`${root}${sep}`)) return undefined;
  return abs;
}

function yamlErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\n+/g, " ").trim();
}

function skillMarkdownPresent(dir: string): boolean {
  const stats = lstatIfExists(join(dir, "SKILL.md"));
  return stats !== undefined && (stats.isFile() || stats.isSymbolicLink());
}

function collectSkillSubdirectories(parent: string): string[] {
  const dirs: string[] = [];
  for (const entry of readdirSync(parent).sort()) {
    const child = join(parent, entry);
    const stats = lstatIfExists(child);
    if (!stats || stats.isSymbolicLink() || !stats.isDirectory()) continue;
    if (skillMarkdownPresent(child)) dirs.push(child);
  }
  return dirs;
}

export function discoverValidateSkillDirs(rawPaths: readonly string[], cwd: string): string[] {
  if (rawPaths.length === 0) {
    throw new SkillsRefusal(
      "bad_request",
      "lusor skills validate needs one or more paths to a SKILL.md file, a skill folder, or a parent folder of skills",
    );
  }

  const found: string[] = [];
  const seen = new Set<string>();
  const add = (dir: string) => {
    const resolved = resolve(dir);
    if (seen.has(resolved)) return;
    seen.add(resolved);
    found.push(resolved);
  };

  for (const raw of rawPaths) {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new SkillsRefusal("bad_request", "lusor skills validate needs a non-empty path");
    }
    const resolved = resolve(cwd, trimmed);
    const stats = lstatIfExists(resolved);
    if (!stats) {
      throw new SkillsRefusal("not_found", `path not found: ${resolved}`);
    }
    if (stats.isSymbolicLink()) {
      throw new SkillsRefusal("unsafe_path", `refusing symbolic link at validate path: ${resolved}`);
    }
    if (stats.isFile()) {
      if (basename(resolved) !== "SKILL.md") {
        throw new SkillsRefusal(
          "bad_request",
          `path is not a SKILL.md file, a skill folder, or a parent folder of skills: ${resolved}`,
        );
      }
      add(dirname(resolved));
      continue;
    }
    if (!stats.isDirectory()) {
      throw new SkillsRefusal("unsafe_path", `refusing non-regular entry at validate path: ${resolved}`);
    }
    if (skillMarkdownPresent(resolved)) {
      add(resolved);
      continue;
    }
    const children = collectSkillSubdirectories(resolved);
    if (children.length === 0) {
      throw new SkillsRefusal("not_found", `no SKILL.md or skill subdirectories in ${resolved}`);
    }
    for (const child of children) add(child);
  }

  return found;
}

function collectSymlinkErrors(skillDir: string): string[] {
  const errors: string[] = [];
  const stack = [skillDir];
  const root = resolve(skillDir);
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) continue;
    for (const name of readdirSync(dir).sort().reverse()) {
      const abs = join(dir, name);
      const rel = relative(root, abs).split(sep).join("/");
      const stats = lstatIfExists(abs);
      if (!stats) continue;
      if (stats.isSymbolicLink()) {
        errors.push(`symbolic link at ${rel}`);
        continue;
      }
      if (stats.isDirectory()) {
        stack.push(abs);
      } else if (!stats.isFile()) {
        errors.push(`non-regular entry at ${rel}`);
      }
    }
  }
  errors.sort();
  return errors;
}

function validatePlatformField(raw: unknown, errors: string[]): void {
  if (raw === undefined) return;
  if (typeof raw === "string") {
    const value = raw.trim();
    if (!SKILL_PLATFORMS.has(value)) {
      errors.push(`platform must be "android", "ios", or a non-empty array of those values, not "${raw}"`);
    }
    return;
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push('platform must be "android", "ios", or a non-empty array of those values');
    return;
  }
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string" || !SKILL_PLATFORMS.has(item.trim())) {
      errors.push(
        `platform contains unknown value ${typeof item === "string" ? `"${item}"` : JSON.stringify(item)}`,
      );
      continue;
    }
    const value = item.trim();
    if (seen.has(value)) {
      errors.push(`platform contains duplicate value "${value}"`);
      continue;
    }
    seen.add(value);
  }
}

function validateVerificationJson(filePath: string, errors: string[]): void {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    errors.push(`verification.json could not be read: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    errors.push(`verification.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (!isPlainObject(parsed)) {
    errors.push("verification.json must be a JSON object");
    return;
  }
  if (!Array.isArray(parsed.runs)) {
    errors.push("verification.json must have a runs array");
    return;
  }
  parsed.runs.forEach((run, index) => {
    if (!isPlainObject(run)) {
      errors.push(`verification.json runs[${index}] must be an object`);
      return;
    }
    if (typeof run.date !== "string") {
      errors.push(`verification.json runs[${index}] must have a string date`);
    }
    if (run.result !== "pass" && run.result !== "fail") {
      errors.push(`verification.json runs[${index}] result must be "pass" or "fail"`);
    }
    if (typeof run.task !== "string") {
      errors.push(`verification.json runs[${index}] must have a string task`);
    }
    if (run.platform !== "android" && run.platform !== "ios") {
      errors.push(`verification.json runs[${index}] platform must be "android" or "ios"`);
    }
  });
}

function validateReferences(
  skillDir: string,
  linked: ReadonlySet<string>,
  symlinkErrors: ReadonlySet<string>,
  errors: string[],
  warnings: string[],
): void {
  const refsDir = join(skillDir, "references");
  const stats = lstatIfExists(refsDir);
  if (!stats) {
    for (const href of [...linked].sort()) {
      errors.push(`SKILL.md links to missing ${href}`);
    }
    return;
  }
  if (stats.isSymbolicLink()) {
    for (const href of [...linked].sort()) {
      errors.push(`SKILL.md links to ${href}, which is not a regular file`);
    }
    return;
  }
  if (!stats.isDirectory()) {
    errors.push("references/ must be a directory");
    return;
  }

  const present = new Set<string>();
  for (const name of readdirSync(refsDir).sort()) {
    const abs = join(refsDir, name);
    const rel = `references/${name}`;
    const child = lstatIfExists(abs);
    if (!child) continue;
    if (child.isSymbolicLink()) continue;
    if (child.isDirectory()) {
      errors.push(`references/ contains a subdirectory: ${name}`);
      continue;
    }
    if (!child.isFile()) {
      errors.push(`references/ contains a non-regular entry: ${name}`);
      continue;
    }
    if (!name.endsWith(".md")) {
      errors.push(`references/ contains a non-markdown file: ${name}`);
      continue;
    }
    present.add(rel);
    const refText = readFileSync(abs, "utf8");
    errors.push(...collectDashIssues(refText, rel));
  }

  for (const href of [...linked].sort()) {
    const abs = confinedRelPath(skillDir, href);
    if (!abs) {
      errors.push(`SKILL.md links to ${href}, which is not a regular file`);
      continue;
    }
    const target = lstatIfExists(abs);
    if (!target) {
      errors.push(`SKILL.md links to missing ${href}`);
    } else if (target.isSymbolicLink() || !target.isFile()) {
      errors.push(`SKILL.md links to ${href}, which is not a regular file`);
    }
  }

  for (const rel of [...present].sort()) {
    if (!linked.has(rel) && !symlinkErrors.has(rel)) {
      warnings.push(`${rel} is not linked from SKILL.md`);
    }
  }
}

export function validateSkillDirectory(skillDir: string): SkillValidationResult {
  const resolved = resolve(skillDir);
  const folderName = basename(resolved);
  const errors: string[] = [];
  const warnings: string[] = [];
  const symlinkErrors = collectSymlinkErrors(resolved);
  errors.push(...symlinkErrors);
  const symlinkErrorSet = new Set(symlinkErrors);

  const skillMdPath = join(resolved, "SKILL.md");
  const skillMdStats = lstatIfExists(skillMdPath);
  let parsedName: string | undefined;

  if (!skillMdStats) {
    errors.push("SKILL.md is missing");
  } else if (skillMdStats.isSymbolicLink()) {
    // reported in symlinkErrors
  } else if (!skillMdStats.isFile()) {
    errors.push("SKILL.md is not a regular file");
  } else {
    const text = readFileSync(skillMdPath, "utf8");
    const span = frontMatterSpan(text);
    if (!span) {
      errors.push("SKILL.md must start with YAML front matter delimited by ---");
      errors.push(...collectDashIssues(text, "SKILL.md"));
      errors.push(...collectRefusalHeadingIssues(text, "SKILL.md", 0));
      validateReferences(resolved, collectReferenceLinks(text, 0), symlinkErrorSet, errors, warnings);
    } else {
      let parsed: unknown;
      try {
        parsed = parseYaml(span.yaml);
      } catch (error) {
        errors.push(`SKILL.md has malformed YAML front matter: ${yamlErrorMessage(error)}`);
        parsed = undefined;
      }
      if (parsed !== undefined && !isPlainObject(parsed)) {
        errors.push("SKILL.md front matter must be a YAML mapping");
      } else if (isPlainObject(parsed)) {
        if (typeof parsed.name !== "string") {
          errors.push("name is required and must be a string");
        } else {
          const name = parsed.name.trim();
          if (!name) {
            errors.push("name is required and must be a string");
          } else {
            parsedName = name;
            if (!isValidSkillName(name)) {
              errors.push(`name "${name}" must match ${SKILL_NAME_RE}`);
            }
            if (name !== folderName) {
              errors.push(`name "${name}" does not match the folder name "${folderName}"`);
            }
          }
        }
        if (typeof parsed.description !== "string" || !parsed.description.trim()) {
          errors.push("description is required and must be a non-empty string");
        }
        validatePlatformField(parsed.platform, errors);
      }

      const body = text.slice(span.end).trim();
      if (!body) {
        errors.push("SKILL.md must have markdown instructions after the front matter");
      }
      errors.push(...collectDashIssues(text, "SKILL.md"));
      errors.push(...collectRefusalHeadingIssues(text, "SKILL.md", span.end));
      validateReferences(resolved, collectReferenceLinks(text, span.end), symlinkErrorSet, errors, warnings);
    }
  }

  if (!skillMdStats || skillMdStats.isSymbolicLink() || !skillMdStats.isFile()) {
    const refsStats = lstatIfExists(join(resolved, "references"));
    if (refsStats && (refsStats.isDirectory() || refsStats.isSymbolicLink() || refsStats.isFile())) {
      validateReferences(resolved, new Set(), symlinkErrorSet, errors, warnings);
    }
  }

  const verificationPath = join(resolved, "verification.json");
  const verificationStats = lstatIfExists(verificationPath);
  if (verificationStats?.isFile() && !verificationStats.isSymbolicLink()) {
    validateVerificationJson(verificationPath, errors);
  } else if (verificationStats && !verificationStats.isSymbolicLink() && !verificationStats.isFile()) {
    errors.push("verification.json is not a regular file");
  }

  return {
    path: resolved,
    name: parsedName ?? folderName,
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function validateSkillPaths(rawPaths: readonly string[], cwd: string): SkillsValidateReport {
  const dirs = discoverValidateSkillDirs(rawPaths, cwd);
  const results = dirs.map((dir) => validateSkillDirectory(dir));
  const invalid = results.filter((result) => !result.valid).length;
  return {
    ok: invalid === 0,
    action: "validate",
    count: results.length,
    valid: results.length - invalid,
    invalid,
    results,
  };
}

export async function runSkillsCommand(
  argv: string[],
  overrides: SkillsCommandOverrides = {},
): Promise<number> {
  const cwd = overrides.cwd ?? process.cwd();
  const homeDir = overrides.homeDir ?? homedir();
  const env = overrides.env ?? process.env;
  const fetchImpl = overrides.fetchImpl ?? fetch;

  let cleanupSource: (() => void) | undefined;
  try {
    if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
      process.stdout.write(SKILLS_USAGE);
      return 0;
    }

    const { values, positionals, tokens } = parseArgs({
      args: argv,
      options: SKILLS_FLAGS,
      allowPositionals: true,
      strict: false,
      tokens: true,
    });

    if (values.help === true) {
      process.stdout.write(SKILLS_USAGE);
      return 0;
    }

    const [subcommand, ...extraPositionals] = positionals;
    if (subcommand !== "list" && subcommand !== "install" && subcommand !== "validate") {
      throw new SkillsRefusal(
        "bad_request",
        subcommand
          ? `unknown skills subcommand "${subcommand}"; use list, install, or validate`
          : "name a skills subcommand: list, install, or validate",
      );
    }
    if (subcommand !== "validate" && extraPositionals.length > 0) {
      throw new SkillsRefusal(
        "bad_request",
        `lusor skills ${subcommand} takes no extra positional arguments (got "${extraPositionals[0]}")`,
      );
    }

    const allowedFlags =
      subcommand === "list"
        ? LIST_ALLOWED_FLAGS
        : subcommand === "install"
          ? INSTALL_ALLOWED_FLAGS
          : VALIDATE_ALLOWED_FLAGS;
    const seenSingle = new Set<string>();
    const rawSkills: string[] = [];

    for (const token of tokens) {
      if (token.kind !== "option") continue;
      if (!isSkillsFlag(token.name)) {
        throw new SkillsRefusal(
          "unsupported_option",
          `--${token.name} is not an option of lusor skills ${subcommand}`,
        );
      }
      const flagName = token.name;
      if (!allowedFlags.has(flagName)) {
        throw new SkillsRefusal(
          "unsupported_option",
          `--${flagName} is not an option of lusor skills ${subcommand}`,
        );
      }
      if (flagName === "dry-run" || flagName === "json" || flagName === "help") {
        if (token.value !== undefined) {
          throw new SkillsRefusal("bad_request", `--${flagName} takes no value`);
        }
        continue;
      }
      if (typeof token.value !== "string" || !token.value.trim()) {
        throw new SkillsRefusal("bad_request", `--${flagName} needs a value`);
      }
      if (flagName === "skill") {
        rawSkills.push(token.value);
        continue;
      }
      if (seenSingle.has(flagName)) {
        throw new SkillsRefusal("bad_request", `--${flagName} is given more than once`);
      }
      seenSingle.add(flagName);
    }

    if (subcommand === "validate") {
      const report = validateSkillPaths(extraPositionals, cwd);
      printJson(report);
      return report.invalid === 0 ? 0 : 1;
    }

    let lang: SkillLang = "en";
    if (typeof values.lang === "string") {
      const normalized = normalizeSkillLang(values.lang);
      if (!normalized) {
        throw new SkillsRefusal("bad_request", `--lang must be en or ko, not "${values.lang}"`);
      }
      lang = normalized;
    }

    let group: SkillGroupFilter = "all";
    if (typeof values.group === "string") {
      const normalized = normalizeSkillGroup(values.group);
      if (!normalized) {
        throw new SkillsRefusal(
          "bad_request",
          `--group must be core, apps, kits, or all, not "${values.group}"`,
        );
      }
      group = normalized;
    }

    const sourceArg = typeof values.source === "string" ? values.source.trim() : undefined;

    if (subcommand === "install") {
      const targetArg = typeof values.target === "string" ? values.target.trim() : undefined;
      const agentArg = typeof values.agent === "string" ? values.agent.trim() : undefined;
      const scopeArg = typeof values.scope === "string" ? values.scope.trim() : undefined;

      if (targetArg && (agentArg || scopeArg)) {
        throw new SkillsRefusal("bad_request", "--target cannot be combined with --agent or --scope");
      }

      let agent: SkillAgent | undefined;
      let scope: SkillScope | undefined;
      let targetDir: string;

      if (targetArg) {
        targetDir = resolve(cwd, targetArg);
      } else {
        agent = agentArg ? normalizeSkillAgent(agentArg) : "agents";
        if (!agent) {
          throw new SkillsRefusal(
            "bad_request",
            `--agent must be claude, cursor, codex, pi, or agents, not "${agentArg}"`,
          );
        }
        scope = scopeArg ? normalizeSkillScope(scopeArg) : "user";
        if (!scope) {
          throw new SkillsRefusal("bad_request", `--scope must be user or project, not "${scopeArg}"`);
        }
        targetDir = resolveSkillsTargetDir({ agent, scope, homeDir, cwd });
      }

      const requestedSkills = parseSkillNames(rawSkills);
      const dryRun = values["dry-run"] === true;

      const baseDir = targetArg ? undefined : (scope === "user" ? homeDir : cwd);
      const confined = resolveConfinedTarget(targetDir, baseDir);
      targetDir = confined.targetDir;

      let resolvedSourceDir: string;
      let sourceLabel: string;
      if (sourceArg) {
        resolvedSourceDir = resolve(cwd, sourceArg);
        sourceLabel = resolvedSourceDir;
      } else {
        const rawUrl = env[SKILLS_SOURCE_URL_ENV]?.trim() || DEFAULT_SKILLS_SOURCE_URL;
        const parsedUrl = validateSkillsSourceUrl(rawUrl);
        sourceLabel = sanitizeUrlForDisplay(parsedUrl.toString());
        const downloaded = await downloadSkillsArchive(parsedUrl, fetchImpl, {
          maxArchiveBytes: overrides.maxArchiveBytes,
          downloadTimeoutMs: overrides.downloadTimeoutMs,
        });
        resolvedSourceDir = downloaded.dir;
        cleanupSource = downloaded.cleanup;
      }

      const discovered = discoverSkillsFromDir(resolvedSourceDir);
      const selected = filterSkills(discovered, group, requestedSkills);
      const plans = selected.map((skill) => planSkillInstall(skill, targetDir, lang));
      const installed = plans.map((plan) =>
        executeSkillInstallPlan(plan, confined.anchorDir, dryRun),
      );

      const report: SkillsInstallReport = {
        ok: true,
        action: "install",
        dryRun,
        lang,
        group,
        source: sourceLabel,
        target: targetDir,
        ...(agent ? { agent } : {}),
        ...(scope ? { scope } : {}),
        count: installed.length,
        installed,
      };
      printJson(report);
      return 0;
    }

    let resolvedSourceDir: string;
    let sourceLabel: string;
    if (sourceArg) {
      resolvedSourceDir = resolve(cwd, sourceArg);
      sourceLabel = resolvedSourceDir;
    } else {
      const rawUrl = env[SKILLS_SOURCE_URL_ENV]?.trim() || DEFAULT_SKILLS_SOURCE_URL;
      const parsedUrl = validateSkillsSourceUrl(rawUrl);
      sourceLabel = sanitizeUrlForDisplay(parsedUrl.toString());
      const downloaded = await downloadSkillsArchive(parsedUrl, fetchImpl, {
        maxArchiveBytes: overrides.maxArchiveBytes,
        downloadTimeoutMs: overrides.downloadTimeoutMs,
      });
      resolvedSourceDir = downloaded.dir;
      cleanupSource = downloaded.cleanup;
    }

    const discovered = discoverSkillsFromDir(resolvedSourceDir);
    const filtered = filterSkills(discovered, group, []);
    const items = filtered.map((skill) => toSkillListItem(skill, lang));

    const report: SkillsListReport = {
      ok: true,
      action: "list",
      lang,
      group,
      source: sourceLabel,
      count: items.length,
      skills: items,
    };
    printJson(report);
    return 0;
  } catch (error) {
    if (error instanceof SkillsRefusal) {
      printJson({ success: false, error: error.message });
      return 2;
    }
    printJson({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    });
    return 1;
  } finally {
    cleanupSource?.();
  }
}

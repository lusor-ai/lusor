import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DEVICE_FILE_MAX_BYTES, shQuote, validateDeviceFilePath } from "./shortcuts.js";

export const DEVICE_FILE_ROOTS = ["/sdcard/", "/storage/emulated/0/", "/data/local/tmp/"] as const;
export const DEVICE_RUNTIME_ROOT = "/data/local/tmp/";
export const DEVICE_STAGING_PREFIX = ".lusor-tmp-";

export const DEVICE_FILE_MARKS = {
  link: "lusor-link",
  escape: "lusor-escape",
  runtime: "lusor-runtime",
  missing: "lusor-missing",
  folder: "lusor-folder",
  denied: "lusor-denied",
  type: "lusor-type:",
  size: "lusor-size:",
  data: "lusor-data:",
  saved: "lusor-saved:",
  stat: "lusor-stat:",
  swapped: "lusor-swapped",
  changed: "lusor-changed",
} as const;

export type DeviceFileOperation = "push_file" | "pull_file";

export interface DeviceFileRefusal {
  answered: false;
  status: number;
  error: string;
}

export type DevicePathCheck =
  | { ok: true; value: string }
  | { ok: false; status: 400; error: string };

export type DeviceSavedFileCheck =
  | { ok: true; bytes: number }
  | { ok: false; missing: true }
  | { ok: false; missing: false; status: 502; error: string };

export interface DevicePullStat {
  devIno: string;
  bytes: number;
  type: string;
}

export interface DevicePushSource {
  kind: "raw" | "base64";
  path: string;
}

export interface BoundedPullDest {
  path: string;
  root: string;
  validate?: (partPath: string, bytes: number) => Promise<boolean> | boolean;
}

export type BoundedStreamSource =
  | { kind: "stream"; stream: AsyncIterable<Uint8Array>; onAbort?: () => void }
  | { kind: "command"; command: string; args: string[]; stderrLimit?: number };

export interface BoundedStreamPullOptions {
  source: BoundedStreamSource;
  maxBytes: number;
  dest?: BoundedPullDest;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface BoundedStreamPullResult {
  ok: boolean;
  bytes: number;
  overflowed: boolean;
  data?: Buffer;
  path?: string;
  code?: number;
  stderr?: string;
  validationFailed?: boolean;
}

const RUNTIME_SEGMENT = /^(?:lusor|lusor-.*|\.lusor.*|dex-.*|dex\..*|.*\.dex)$/i;
const KILL_GRACE_MS = 1000;
const RUNTIME_ROOT_VAR = `$r${DEVICE_FILE_ROOTS.indexOf(DEVICE_RUNTIME_ROOT)}`;
const SHELL_GUARDS = `deny() { echo "$1"; exit 3; }; here() { readlink /proc/self/cwd 2>/dev/null || pwd -P; }; ` +
  DEVICE_FILE_ROOTS.map((r, i) => `r${i}=$(readlink -f ${shQuote(r.slice(0, -1))} 2>/dev/null); [ -n "$r${i}" ] || r${i}=${shQuote(r.slice(0, -1))}; `).join("") +
  `allowed() { case "$1/" in ${DEVICE_FILE_ROOTS.map((_, i) => `"$r${i}"/*`).join("|")}) ;; *) deny ${DEVICE_FILE_MARKS.escape};; esac; ` +
  `case "$1" in "${RUNTIME_ROOT_VAR}"/?*) s=\${1#"${RUNTIME_ROOT_VAR}"/}; s=$(printf '%s' "\${s%%/*}" | tr A-Z a-z); ` +
  `case "$s" in lusor|lusor-*|.lusor*|dex-*|dex.*|*.dex) deny ${DEVICE_FILE_MARKS.runtime};; esac;; esac; }; `;

let lastPartNonce = 0;

const symlinkRefusal = (path: string) => Object.assign(new Error(`${path} is a link or not a directory`), { code: "ELOOP" });

function assertWithinRoot(targetPath: string, root: string): string {
  const top = resolve(root);
  const resolved = resolve(targetPath);
  const inside = relative(top, resolved);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error(`${targetPath} is outside ${root}`);
  }
  return resolved;
}

function assertFileWithinRoot(targetPath: string, root: string): string {
  const resolved = assertWithinRoot(targetPath, root);
  if (resolved === resolve(root)) throw new Error(`${targetPath} must name a file inside ${root}`);
  return resolved;
}

function errorCode(error: unknown): unknown {
  return error && typeof error === "object" && "code" in error ? error.code : undefined;
}

interface FileConfinementHost {
  platform: NodeJS.Platform;
  open: typeof open;
  lstat: typeof lstat;
  mkdir: typeof mkdir;
}

const defaultHost: FileConfinementHost = {
  platform: process.platform,
  open,
  lstat,
  mkdir,
};

let activeHost: FileConfinementHost = defaultHost;

function isWindows(): boolean {
  return activeHost.platform === "win32";
}

/** @internal Test seam for exercising platform-specific confinement paths. */
export async function withFileConfinementHost<T>(
  overrides: Partial<FileConfinementHost>,
  run: () => Promise<T>,
): Promise<T> {
  const previous = activeHost;
  activeHost = { ...previous, ...overrides };
  try {
    return await run();
  } finally {
    activeHost = previous;
  }
}

async function ownedDirectory(path: string): Promise<void> {
  await activeHost.mkdir(path, { mode: 0o700 }).catch((error: unknown) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  if (isWindows()) {
    const st = await activeHost.lstat(path);
    if (st.isSymbolicLink() || !st.isDirectory()) throw symlinkRefusal(path);
    return;
  }
  const dir = await activeHost.open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW).catch((error: unknown) => {
    const code = errorCode(error);
    throw code === "ENOTDIR" || code === "ELOOP" ? symlinkRefusal(path) : error;
  });
  try {
    await dir.chmod(0o700);
  } finally {
    await dir.close();
  }
}

/**
 * Makes `dir` a directory with mode 0700, tightening one that already exists. `root` (default `dir`) and every directory
 * from `root` down to `dir` get the same treatment, and a link or non-directory among them is refused with `ELOOP`.
 * Missing parents of `root` are created with mode 0700; links there are followed.
 */
export async function ownerDir(dir: string, root: string = dir): Promise<void> {
  const top = resolve(root);
  const resolved = assertWithinRoot(dir, top);
  const inside = relative(top, resolved);
  await activeHost.mkdir(dirname(top), { recursive: true, mode: 0o700 });
  let current = top;
  await ownedDirectory(current);
  for (const segment of inside.split(sep).filter(Boolean)) {
    current = join(current, segment);
    await ownedDirectory(current);
  }
}

/** Writes `data` to `path` with mode 0600. A link at `path` is refused with `ELOOP`. */
export async function writeOwnerFile(path: string, data: string | Uint8Array): Promise<void> {
  if (isWindows()) {
    const existing = await activeHost.lstat(path).catch((error: unknown) => {
      if (errorCode(error) === "ENOENT") return undefined;
      throw error;
    });
    if (existing?.isSymbolicLink()) throw symlinkRefusal(path);
    const file = await activeHost.open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC, 0o600);
    try {
      await file.writeFile(data);
    } finally {
      await file.close();
    }
    return;
  }
  const file = await activeHost.open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
  try {
    await file.chmod(0o600);
    await file.writeFile(data);
  } finally {
    await file.close();
  }
}

/** Sets mode 0600 on a file another program wrote. A link at `path` is refused with `ELOOP`. */
export async function restrictToOwner(path: string): Promise<void> {
  if (isWindows()) {
    const st = await activeHost.lstat(path);
    if (st.isSymbolicLink()) throw symlinkRefusal(path);
    if (!st.isFile()) {
      throw Object.assign(new Error(`${path} is not a regular file`), { code: st.isDirectory() ? "EISDIR" : "EINVAL" });
    }
    return;
  }
  const file = await activeHost.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    await file.chmod(0o600);
  } finally {
    await file.close();
  }
}

function partPathOf(targetPath: string): string {
  lastPartNonce = Math.max(Date.now(), lastPartNonce + 1);
  return `${targetPath}.${process.pid}.${lastPartNonce}.part`;
}

async function commitOwnerFile(partPath: string, targetPath: string): Promise<void> {
  await restrictToOwner(partPath);
  await rename(partPath, targetPath);
}

async function stageOwnerFile<T>(
  targetPath: string,
  root: string,
  writeAndCheck: (partPath: string) => Promise<T | undefined>,
): Promise<T | undefined> {
  assertFileWithinRoot(targetPath, root);
  await ownerDir(dirname(targetPath), root);
  const partPath = partPathOf(targetPath);
  let committed = false;
  try {
    const checked = await writeAndCheck(partPath);
    if (checked === undefined) return undefined;
    await commitOwnerFile(partPath, targetPath);
    committed = true;
    return checked;
  } finally {
    if (!committed) await rm(partPath, { force: true });
  }
}

function isReservedDevicePath(path: string): boolean {
  return (path.startsWith(DEVICE_RUNTIME_ROOT) && RUNTIME_SEGMENT.test(path.slice(DEVICE_RUNTIME_ROOT.length).split("/")[0] ?? ""))
    || path.split("/").some((s) => s.toLowerCase().startsWith(DEVICE_STAGING_PREFIX));
}

function validateDevicePath(what: DeviceFileOperation, path: unknown): DevicePathCheck {
  const checked = validateDeviceFilePath(path);
  if (!checked.ok) return { ok: false, status: 400, error: `${what}: ${checked.error}` };
  if (isReservedDevicePath(checked.value)) {
    return { ok: false, status: 400, error: `${what}: ${checked.value} is in Lusor's own files on the phone, which files cannot touch` };
  }
  return { ok: true, value: checked.value };
}

function resolvePullMaxBytes(asked: unknown, hardMax = DEVICE_FILE_MAX_BYTES): { ok: true; value: number } | { ok: false; error: string } {
  if (asked !== undefined && !(typeof asked === "number" && Number.isSafeInteger(asked) && asked > 0)) {
    return { ok: false, error: "maxBytes must be a positive integer" };
  }
  return { ok: true, value: Math.min(asked ?? hardMax, hardMax) };
}

function assertNonNegativeInt(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative safe integer`);
}

function pinnedParentWalk(path: string, create: boolean): { walk: string; base: string; name: string } {
  const root = DEVICE_FILE_ROOTS.find((r) => path.startsWith(r));
  if (!root) throw new Error(`${path} is outside ${DEVICE_FILE_ROOTS.join(", ")}`);
  const rest = path.slice(root.length);
  const parts = rest.split("/");
  const leaf = parts.pop();
  if (!leaf) throw new Error(`${path} must name a file, not a directory`);
  if (leaf === "." || leaf === ".." || parts.some((p) => p === "" || p === "." || p === "..")) {
    throw new Error(`${path} may not contain empty, . or .. segments`);
  }
  const base = shQuote(leaf);
  const step = (dir: string) => {
    const d = shQuote(`./${dir}`);
    const link = `[ -L ${d} ] && deny ${DEVICE_FILE_MARKS.link}; `;
    return `${link}${create ? `[ -e ${d} ] || { allowed "$(here)"/${shQuote(dir)}; mkdir ${d} 2>/dev/null; }; ${link}` : ""}` +
      `[ -d ${d} ] || deny ${DEVICE_FILE_MARKS.missing}; cd -P ${d} 2>/dev/null || deny ${DEVICE_FILE_MARKS.missing}; allowed "$(here)"; `;
  };
  const walk = `${SHELL_GUARDS}cd -P ${shQuote(root.slice(0, -1))} 2>/dev/null || deny ${DEVICE_FILE_MARKS.missing}; allowed "$(here)"; ${parts.map(step).join("")}`;
  return { walk, base, name: `./${base}` };
}

function pushScript(path: string, source: DevicePushSource): string {
  const { walk, base, name } = pinnedParentWalk(path, true);
  const staged = `./${DEVICE_STAGING_PREFIX}${randomUUID()}`;
  const settled = `[ -L ${name} ] && deny ${DEVICE_FILE_MARKS.link}; [ -d ${name} ] && deny ${DEVICE_FILE_MARKS.folder}; `;
  const stageCommand = source.kind === "base64" ? `base64 -d ${shQuote(source.path)}` : `cat ${shQuote(source.path)}`;
  return `${walk}allowed "$(here)"/${base}; ${settled}[ ! -e ${name} ] || [ -f ${name} ] || deny "${DEVICE_FILE_MARKS.type}$(stat -c %F ${name})"; ` +
    `trap 'rm -f ${staged}' EXIT; ${stageCommand} > ${staged} || exit 1; ${settled}` +
    `mv -fT ${staged} ${name} || exit 1; ` +
    `if [ -L ${name} ] || [ ! -f ${name} ]; then deny ${DEVICE_FILE_MARKS.changed}; fi; ` +
    `echo "${DEVICE_FILE_MARKS.saved}$(stat -c '%s:%F' ${name})"`;
}

function openedLeafPrefix(path: string, opts: { statFormat: string; suppressStderr?: boolean }): string {
  const { walk, name } = pinnedParentWalk(path, false);
  const silence = opts.suppressStderr ? "exec 2>/dev/null; " : "";
  const openRedir = opts.suppressStderr ? "" : " 2>/dev/null";
  return `${silence}${walk}[ -L ${name} ] && deny ${DEVICE_FILE_MARKS.link}; [ -e ${name} ] || deny ${DEVICE_FILE_MARKS.missing}; ` +
    `[ -d ${name} ] && deny ${DEVICE_FILE_MARKS.folder}; [ -f ${name} ] || deny "${DEVICE_FILE_MARKS.type}$(stat -c %F ${name})"; ` +
    `{ command exec 3< ${name}; }${openRedir} || deny ${DEVICE_FILE_MARKS.denied}; ` +
    `p=$(readlink /proc/self/fd/0 <&3); [ -n "$p" ] || deny ${DEVICE_FILE_MARKS.escape}; allowed "$p"; ` +
    `st=$(stat -L -c ${shQuote(opts.statFormat)} /proc/self/fd/0 <&3) || exit 1; `;
}

function pullStreamScript(path: string, maxBytes: number): string {
  assertNonNegativeInt("maxBytes", maxBytes);
  return `${openedLeafPrefix(path, { statFormat: "%s:%F", suppressStderr: true })}s=\${st%%:*}; ` +
    `case "\${st#*:}" in "regular file"|"regular empty file") ;; *) deny "${DEVICE_FILE_MARKS.type}\${st#*:}";; esac; ` +
    `[ "$s" -gt ${maxBytes} ] && deny "${DEVICE_FILE_MARKS.size}$s"; echo "${DEVICE_FILE_MARKS.data}$s"; exec cat <&3`;
}

function pullStatScript(path: string): string {
  return `${openedLeafPrefix(path, { statFormat: "%d:%i:%s:%F" })}echo "${DEVICE_FILE_MARKS.stat}$st"`;
}

function pullChunkScript(path: string, devIno: string, size: number, block: number, chunkBytes: number): string {
  assertNonNegativeInt("size", size);
  assertNonNegativeInt("block", block);
  assertNonNegativeInt("chunkBytes", chunkBytes);
  const expected = shQuote(`${devIno}:${size}`);
  return `${openedLeafPrefix(path, { statFormat: "%d:%i:%s:%F" })}case "$st" in ${shQuote(devIno)}:*) ;; *) deny ${DEVICE_FILE_MARKS.swapped};; esac; ` +
    `[ "\${st%:*}" = ${expected} ] || deny ${DEVICE_FILE_MARKS.changed}; dd bs=${chunkBytes} skip=${block} count=1 <&3 2>/dev/null | base64; ` +
    `[ "$(stat -L -c '%d:%i:%s' /proc/self/fd/0 <&3)" = ${expected} ] || deny ${DEVICE_FILE_MARKS.changed}`;
}

function parseRefusal(
  what: DeviceFileOperation,
  path: string,
  output: string,
  maxBytes = DEVICE_FILE_MAX_BYTES,
): DeviceFileRefusal | undefined {
  const lines = output.split("\n").map((l) => l.trim());
  const has = (mark: string) => lines.includes(mark);
  const valued = (mark: string) => lines.find((l) => l.startsWith(mark))?.slice(mark.length);
  const refuse = (status: number, reason: string): DeviceFileRefusal => ({ answered: false, status, error: `${what}: ${reason}` });
  if (has(DEVICE_FILE_MARKS.link)) return refuse(422, `${path} passes through a link, which files cannot follow`);
  if (has(DEVICE_FILE_MARKS.escape)) return refuse(422, `${path} resolves outside /sdcard, /storage/emulated/0 and /data/local/tmp`);
  if (has(DEVICE_FILE_MARKS.runtime)) return refuse(422, `${path} is in Lusor's own files on the phone, which files cannot touch`);
  if (has(DEVICE_FILE_MARKS.missing)) {
    return what === "pull_file" ? refuse(404, `no file at ${path}`) : refuse(422, `a folder on the way to ${path} could not be opened`);
  }
  if (has(DEVICE_FILE_MARKS.folder)) return refuse(422, `${path} is a folder on the phone`);
  if (has(DEVICE_FILE_MARKS.denied)) return refuse(422, `${path} cannot be read`);
  if (has(DEVICE_FILE_MARKS.swapped)) return refuse(422, `${path} was replaced on the phone while it was read`);
  if (has(DEVICE_FILE_MARKS.changed)) {
    return refuse(409, `${path} changed on the phone while it was ${what === "pull_file" ? "read" : "saved"}; try again`);
  }
  const type = valued(DEVICE_FILE_MARKS.type);
  if (type !== undefined) return refuse(422, `${path} is a ${type || "special file"}, not a regular file`);
  const size = valued(DEVICE_FILE_MARKS.size);
  if (size !== undefined) return refuse(413, `the file is ${size} bytes; at most ${maxBytes} are allowed`);
  return undefined;
}

function parseSavedFile(path: string, output: string, expectedBytes: number): DeviceSavedFileCheck {
  const saved = output.split("\n").map((l) => l.trim()).find((l) => l.startsWith(DEVICE_FILE_MARKS.saved))?.slice(DEVICE_FILE_MARKS.saved.length);
  if (!saved) return { ok: false, missing: true };
  const sepIndex = saved.indexOf(":");
  const bytes = Number(saved.slice(0, sepIndex));
  const type = saved.slice(sepIndex + 1);
  if (!/^regular (?:empty )?file$/.test(type) || bytes !== expectedBytes) {
    return { ok: false, missing: false, status: 502, error: `push_file: ${path} reads ${saved} after the save, not ${expectedBytes} bytes` };
  }
  return { ok: true, bytes };
}

function parsePullStat(output: string): DevicePullStat | undefined {
  const line = output.split("\n").map((l) => l.trim()).find((l) => l.startsWith(DEVICE_FILE_MARKS.stat))?.slice(DEVICE_FILE_MARKS.stat.length);
  const match = line ? /^(\d+:\d+):(\d+):(.+)$/.exec(line) : null;
  if (!match) return undefined;
  const [, devIno, size, type] = match;
  return { devIno, bytes: Number(size), type };
}

/**
 * Shared host-side and Android device-side file confinement helpers.
 * Enforces root containment, parent symlink rejection, owner-only 0700/0600 modes,
 * pinned Android directory/fd walks, atomic `mv -fT` placement, and runtime-path refusals.
 */
export const pinnedFileConfinement = {
  roots: DEVICE_FILE_ROOTS,
  runtimeRoot: DEVICE_RUNTIME_ROOT,
  stagingPrefix: DEVICE_STAGING_PREFIX,
  marks: DEVICE_FILE_MARKS,
  shQuote,
  assertWithinRoot,
  assertFileWithinRoot,
  ownerDir,
  writeOwnerFile,
  restrictToOwner,
  partPathOf,
  commitOwnerFile,
  stageOwnerFile,
  isReservedDevicePath,
  validateDevicePath,
  resolvePullMaxBytes,
  pinnedParentWalk,
  pushScript,
  pullStreamScript,
  pullStatScript,
  pullChunkScript,
  parseRefusal,
  parseSavedFile,
  parsePullStat,
} as const;

function combineSignals(signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const active = signals.filter((s): s is AbortSignal => s !== undefined);
  if (active.length === 0) return undefined;
  return active.length === 1 ? active[0] : AbortSignal.any(active);
}

function destroyIfReadable(stream: AsyncIterable<Uint8Array>): void {
  if ("destroy" in stream && typeof stream.destroy === "function") stream.destroy();
}

function toBuffer(chunk: Uint8Array): Buffer {
  return Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
}

async function writeAll(handle: Awaited<ReturnType<typeof open>>, chunk: Buffer): Promise<void> {
  let offset = 0;
  while (offset < chunk.byteLength) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset);
    if (bytesWritten <= 0) throw new Error("short write while pulling file");
    offset += bytesWritten;
  }
}

async function pullStream(
  source: Extract<BoundedStreamSource, { kind: "stream" }>,
  maxBytes: number,
  dest: BoundedPullDest | undefined,
  signal: AbortSignal | undefined,
): Promise<BoundedStreamPullResult> {
  if (signal?.aborted) throw signal.reason ?? new Error("aborted");
  const abortTransfer = () => {
    source.onAbort?.();
    destroyIfReadable(source.stream);
  };
  signal?.addEventListener("abort", abortTransfer, { once: true });

  let partPath: string | undefined;
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  let committed = false;
  let bytes = 0;
  let overflowed = false;
  const chunks: Buffer[] = [];

  try {
    if (dest) {
      assertFileWithinRoot(dest.path, dest.root);
      await ownerDir(dirname(dest.path), dest.root);
      partPath = partPathOf(dest.path);
      const flags = isWindows()
        ? constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL
        : constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
      handle = await activeHost.open(partPath, flags, 0o600);
      if (!isWindows()) await handle.chmod(0o600);
    }

    try {
      for await (const raw of source.stream) {
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
        const chunk = toBuffer(raw);
        bytes += chunk.byteLength;
        if (bytes > maxBytes) {
          overflowed = true;
          abortTransfer();
          break;
        }
        if (handle) await writeAll(handle, chunk);
        else chunks.push(chunk);
      }
    } catch (err) {
      if (!overflowed) throw err;
    }

    if (signal?.aborted && !overflowed) throw signal.reason ?? new Error("aborted");

    if (handle) {
      const toClose = handle;
      handle = undefined;
      await toClose.close();
    }

    if (overflowed) {
      return { ok: false, overflowed: true, bytes, ...(dest ? {} : { data: Buffer.concat(chunks) }) };
    }

    if (dest && partPath) {
      if (dest.validate && !(await dest.validate(partPath, bytes))) {
        return { ok: false, overflowed: false, bytes, validationFailed: true };
      }
      await commitOwnerFile(partPath, dest.path);
      committed = true;
      return { ok: true, overflowed: false, bytes, path: dest.path };
    }

    return { ok: true, overflowed: false, bytes, data: Buffer.concat(chunks) };
  } finally {
    signal?.removeEventListener("abort", abortTransfer);
    if (handle) await handle.close().catch(() => undefined);
    if (partPath && !committed) await rm(partPath, { force: true }).catch(() => undefined);
  }
}

function appendStderr(current: string, chunk: Buffer, limit: number): string {
  return limit <= 0 ? "" : (current + chunk.toString("utf8")).slice(-limit);
}

function terminateChild(child: ReturnType<typeof spawn>): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  const force = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }, KILL_GRACE_MS);
  force.unref();
  child.once("exit", () => clearTimeout(force));
}

async function pullCommand(
  source: Extract<BoundedStreamSource, { kind: "command" }>,
  maxBytes: number,
  dest: BoundedPullDest | undefined,
  signal: AbortSignal | undefined,
): Promise<BoundedStreamPullResult> {
  if (signal?.aborted) throw signal.reason ?? new Error("aborted");

  if (!dest) {
    return new Promise<BoundedStreamPullResult>((resolvePull, rejectPull) => {
      const child = spawn(source.command, source.args, { stdio: ["ignore", "pipe", "pipe"] });
      const out: Buffer[] = [];
      let stderr = "";
      const stderrBuffers: Buffer[] = [];
      let bytes = 0;
      let overflowed = false;
      const onAbort = () => {
        terminateChild(child);
        child.stdout.destroy();
        child.stderr.destroy();
      };
      const cleanup = () => signal?.removeEventListener("abort", onAbort);
      signal?.addEventListener("abort", onAbort, { once: true });

      child.stdout.on("data", (chunk: Buffer) => {
        if (overflowed) return;
        bytes += chunk.length;
        if (bytes <= maxBytes) {
          out.push(chunk);
          return;
        }
        overflowed = true;
        terminateChild(child);
        child.stdout.destroy();
      });

      child.stderr.on("data", (chunk: Buffer) => {
        if (source.stderrLimit !== undefined) {
          stderr = appendStderr(stderr, chunk, source.stderrLimit);
        } else {
          stderrBuffers.push(chunk);
        }
      });

      child.on("error", (err) => {
        cleanup();
        if (!overflowed) rejectPull(err);
      });
      child.on("close", (code) => {
        cleanup();
        if (!overflowed && signal?.aborted) {
          rejectPull(signal.reason ?? new Error("aborted"));
          return;
        }
        const exitCode = code ?? -1;
        const stderrText = source.stderrLimit !== undefined ? stderr : Buffer.concat(stderrBuffers).toString("utf8");
        resolvePull({
          ok: !overflowed && exitCode === 0,
          overflowed,
          bytes,
          data: Buffer.concat(out),
          code: exitCode,
          stderr: stderrText,
        });
      });
    });
  }

  assertFileWithinRoot(dest.path, dest.root);
  await ownerDir(dirname(dest.path), dest.root);
  const partPath = partPathOf(dest.path);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  let committed = false;
  let bytes = 0;
  let overflowed = false;
  let onAbort: (() => void) | undefined;

  try {
    const flags = isWindows()
      ? constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL
      : constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
    handle = await activeHost.open(partPath, flags, 0o600);
    if (!isWindows()) await handle.chmod(0o600);
    if (signal?.aborted) throw signal.reason ?? new Error("aborted");

    const child = spawn(source.command, source.args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const stderrBuffers: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => {
      if (source.stderrLimit !== undefined) {
        stderr = appendStderr(stderr, chunk, source.stderrLimit);
      } else {
        stderrBuffers.push(chunk);
      }
    });

    onAbort = () => {
      terminateChild(child);
      child.stdout.destroy();
      child.stderr.destroy();
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    const exited = new Promise<{ code: number } | { error: unknown }>((resolveClose) => {
      child.on("error", (error) => {
        child.stdout.destroy();
        resolveClose({ error });
      });
      child.on("close", (code) => resolveClose({ code: code ?? -1 }));
    });

    try {
      for await (const raw of child.stdout) {
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
        if (!(raw instanceof Uint8Array)) throw new TypeError("Expected binary command output");
        const chunk = toBuffer(raw);
        bytes += chunk.byteLength;
        if (bytes > maxBytes) {
          overflowed = true;
          terminateChild(child);
          child.stdout.destroy();
          child.stderr.destroy();
          break;
        }
        await writeAll(handle, chunk);
      }
    } catch (err) {
      if (!overflowed) {
        terminateChild(child);
        child.stdout.destroy();
        child.stderr.destroy();
        const settled = await exited;
        if ("error" in settled) throw settled.error;
        if (signal?.aborted) throw signal.reason ?? new Error("aborted");
        throw err;
      }
    }

    const settled = await exited;
    if (!overflowed && "error" in settled) throw settled.error;
    if (!overflowed && signal?.aborted) throw signal.reason ?? new Error("aborted");
    const code = "code" in settled ? settled.code : -1;
    const toClose = handle;
    handle = undefined;
    await toClose.close();
    const stderrText = source.stderrLimit !== undefined ? stderr : Buffer.concat(stderrBuffers).toString("utf8");

    if (overflowed || code !== 0) {
      return { ok: false, overflowed, bytes, code, stderr: stderrText };
    }
    if (dest.validate && !(await dest.validate(partPath, bytes))) {
      return { ok: false, overflowed: false, bytes, code, stderr: stderrText, validationFailed: true };
    }
    await commitOwnerFile(partPath, dest.path);
    committed = true;
    return { ok: true, overflowed: false, bytes, path: dest.path, code, stderr: stderrText };
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    if (handle) await handle.close().catch(() => undefined);
    if (!committed) await rm(partPath, { force: true }).catch(() => undefined);
  }
}

/**
 * Pulls bytes from a stream or command stdout while enforcing `maxBytes` during transfer.
 * Aborts early on overflow, removes staged temp files on any failure, and returns exact byte counts.
 */
export async function boundedStreamPull(options: BoundedStreamPullOptions): Promise<BoundedStreamPullResult> {
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0) {
    throw new RangeError("maxBytes must be a positive safe integer");
  }
  const signal = combineSignals([
    options.signal,
    options.timeoutMs !== undefined ? AbortSignal.timeout(options.timeoutMs) : undefined,
  ]);
  switch (options.source.kind) {
    case "stream":
      return pullStream(options.source, options.maxBytes, options.dest, signal);
    case "command":
      return pullCommand(options.source, options.maxBytes, options.dest, signal);
  }
}

import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  boundedStreamPull,
  ownerDir,
  pinnedFileConfinement,
  restrictToOwner,
  withFileConfinementHost,
  writeOwnerFile,
} from "../src/file-confinement.js";

const baseDir = mkdtempSync(join(tmpdir(), "lusor-confinement-"));
afterAll(() => rmSync(baseDir, { recursive: true, force: true }));

function makeTempSubdir(prefix: string): string {
  return mkdtempSync(join(baseDir, `${prefix}-`));
}

function makeTrackedOpen(options: { rejectChmod: boolean }): {
  open: typeof open;
  getChmodCalls: () => number;
  getOpenCalls: () => number;
} {
  let chmodCalls = 0;
  let openCalls = 0;
  const wrappedOpen: typeof open = async (...args) => {
    openCalls += 1;
    const handle = await open(...args);
    return new Proxy(handle, {
      get(target, prop) {
        if (prop === "chmod") {
          return async (mode: number | string) => {
            chmodCalls += 1;
            if (options.rejectChmod) {
              throw Object.assign(new Error("EPERM: operation not permitted, fchmod"), { code: "EPERM" });
            }
            return target.chmod(mode);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
  return {
    open: wrappedOpen,
    getChmodCalls: () => chmodCalls,
    getOpenCalls: () => openCalls,
  };
}

async function expectErrorCode(promise: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeDefined();
  expect(typeof caught === "object" && caught !== null && "code" in caught ? caught.code : undefined).toBe(code);
}

describe("file confinement on win32", () => {
  test("ownerDir creates nested directories without open or fchmod calls", async () => {
    const root = join(makeTempSubdir("win-dir"), "artifacts");
    const nested = join(root, "sessions", "local", "screenshots");
    const tracked = makeTrackedOpen({ rejectChmod: true });

    await withFileConfinementHost({ platform: "win32", open: tracked.open }, async () => {
      await ownerDir(nested, root);
      await ownerDir(nested, root);
    });

    expect(statSync(nested).isDirectory()).toBe(true);
    expect(tracked.getChmodCalls()).toBe(0);
    expect(tracked.getOpenCalls()).toBe(0);
  });

  test("ownerDir still rejects symlinks and non-directories with ELOOP on win32", async () => {
    const sandbox = makeTempSubdir("win-dir-refuse");
    const realDir = join(sandbox, "real");
    const outsideDir = join(sandbox, "outside");
    await ownerDir(realDir);
    await ownerDir(outsideDir);

    const rootLink = join(sandbox, "root-link");
    symlinkSync(outsideDir, rootLink);

    const segLink = join(realDir, "linked-seg");
    symlinkSync(outsideDir, segLink);

    const filePath = join(realDir, "not-a-dir");
    writeFileSync(filePath, "hello");

    const tracked = makeTrackedOpen({ rejectChmod: true });

    await withFileConfinementHost({ platform: "win32", open: tracked.open }, async () => {
      await expectErrorCode(ownerDir(rootLink, rootLink), "ELOOP");
      await expectErrorCode(ownerDir(join(segLink, "child"), realDir), "ELOOP");
      await expectErrorCode(ownerDir(filePath, realDir), "ELOOP");
      await expectErrorCode(ownerDir(join(filePath, "child"), realDir), "ELOOP");
    });

    expect(tracked.getChmodCalls()).toBe(0);
    expect(tracked.getOpenCalls()).toBe(0);
  });

  test("writeOwnerFile writes and overwrites without fchmod and still rejects symlinks with ELOOP", async () => {
    const sandbox = makeTempSubdir("win-write");
    const target = join(sandbox, "state.json");
    const outside = join(sandbox, "outside.txt");
    writeFileSync(outside, "untouched");

    const linkToFile = join(sandbox, "link.json");
    symlinkSync(outside, linkToFile);

    const danglingLink = join(sandbox, "dangling.json");
    symlinkSync(join(sandbox, "does-not-exist.txt"), danglingLink);

    const tracked = makeTrackedOpen({ rejectChmod: true });

    await withFileConfinementHost({ platform: "win32", open: tracked.open }, async () => {
      await writeOwnerFile(target, "first");
      await writeOwnerFile(target, "second");
      await expectErrorCode(writeOwnerFile(linkToFile, "evil"), "ELOOP");
      await expectErrorCode(writeOwnerFile(danglingLink, "evil"), "ELOOP");
    });

    expect(readFileSync(target, "utf8")).toBe("second");
    expect(readFileSync(outside, "utf8")).toBe("untouched");
    expect(tracked.getChmodCalls()).toBe(0);
  });

  test("restrictToOwner skips open and fchmod on win32 while rejecting symlinks and non-regular files", async () => {
    const sandbox = makeTempSubdir("win-restrict");
    const regular = join(sandbox, "file.bin");
    writeFileSync(regular, "ok");

    const subdir = join(sandbox, "folder");
    await ownerDir(subdir);

    const link = join(sandbox, "link.bin");
    symlinkSync(regular, link);

    const tracked = makeTrackedOpen({ rejectChmod: true });

    await withFileConfinementHost({ platform: "win32", open: tracked.open }, async () => {
      await restrictToOwner(regular);
      await expectErrorCode(restrictToOwner(link), "ELOOP");
      await expectErrorCode(restrictToOwner(subdir), "EISDIR");
      await expectErrorCode(restrictToOwner(join(sandbox, "missing.bin")), "ENOENT");
    });

    expect(tracked.getChmodCalls()).toBe(0);
    expect(tracked.getOpenCalls()).toBe(0);
  });

  test("boundedStreamPull stream and command destinations succeed without fchmod on win32", async () => {
    const root = join(makeTempSubdir("win-pull"), "artifacts");
    const streamDest = join(root, "sub", "from-stream.txt");
    const cmdDest = join(root, "sub", "from-cmd.txt");
    const tracked = makeTrackedOpen({ rejectChmod: true });

    await withFileConfinementHost({ platform: "win32", open: tracked.open }, async () => {
      async function* chunks() {
        yield new TextEncoder().encode("hello ");
        yield new TextEncoder().encode("windows");
      }

      const streamRes = await boundedStreamPull({
        source: { kind: "stream", stream: chunks() },
        maxBytes: 1024,
        dest: { path: streamDest, root },
      });
      expect(streamRes).toMatchObject({ ok: true, overflowed: false, bytes: 13, path: streamDest });

      const cmdRes = await boundedStreamPull({
        source: { kind: "command", command: process.execPath, args: ["-e", "process.stdout.write('cmd-ok')"] },
        maxBytes: 1024,
        dest: { path: cmdDest, root },
      });
      expect(cmdRes).toMatchObject({ ok: true, overflowed: false, bytes: 6, path: cmdDest, code: 0 });

      const staged = await pinnedFileConfinement.stageOwnerFile(join(root, "sub", "staged.txt"), root, async (partPath) => {
        writeFileSync(partPath, "staged-ok");
        return "done";
      });
      expect(staged).toBe("done");
    });

    expect(readFileSync(streamDest, "utf8")).toBe("hello windows");
    expect(readFileSync(cmdDest, "utf8")).toBe("cmd-ok");
    expect(readFileSync(join(root, "sub", "staged.txt"), "utf8")).toBe("staged-ok");
    expect(tracked.getChmodCalls()).toBe(0);
  });
});

if (process.platform !== "win32") {
  describe("file confinement on POSIX", () => {
    test("preserves 0700/0600 fchmod enforcement and symlink refusal", async () => {
      const root = join(makeTempSubdir("posix"), "artifacts");
      const nested = join(root, "sessions");
      const file = join(nested, "data.txt");
      const tracked = makeTrackedOpen({ rejectChmod: false });

      await withFileConfinementHost({ platform: "linux", open: tracked.open }, async () => {
        await ownerDir(nested, root);
        chmodSync(nested, 0o755);
        await ownerDir(nested, root);
        expect(statSync(nested).mode & 0o777).toBe(0o700);

        await writeOwnerFile(file, "secret");
        expect(statSync(file).mode & 0o777).toBe(0o600);

        chmodSync(file, 0o644);
        await restrictToOwner(file);
        expect(statSync(file).mode & 0o777).toBe(0o600);

        const link = join(nested, "link");
        symlinkSync(file, link);
        await expectErrorCode(ownerDir(link, root), "ELOOP");
        await expectErrorCode(writeOwnerFile(link, "nope"), "ELOOP");
        await expectErrorCode(restrictToOwner(link), "ELOOP");
      });

      expect(tracked.getChmodCalls()).toBeGreaterThanOrEqual(4);
    });
  });

  describe("boundedStreamPull command cancellation", () => {
    const hang = { kind: "command" as const, command: "sleep", args: ["30"] };

    test("a deadline on a command pull rejects with the deadline's TimeoutError", async () => {
      await expect(boundedStreamPull({ source: hang, maxBytes: 1024, timeoutMs: 100 })).rejects.toMatchObject({ name: "TimeoutError" });
    });

    test("a caller's abort rejects with the caller's own reason", async () => {
      const controller = new AbortController();
      setTimeout(() => controller.abort("caller stopped"), 100);
      await expect(boundedStreamPull({ source: hang, maxBytes: 1024, signal: controller.signal })).rejects.toBe("caller stopped");
    });

    test("a command that ignores SIGTERM is killed once the pull is aborted", async () => {
      const pidFile = join(makeTempSubdir("pull-stubborn"), "pid");
      const script = "process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(process.argv.at(-1), String(process.pid)); setTimeout(() => {}, 30000);";
      const controller = new AbortController();
      const pull = boundedStreamPull({
        source: { kind: "command", command: process.execPath, args: ["-e", script, pidFile] },
        maxBytes: 1024,
        signal: controller.signal,
      });
      pull.catch(() => {});
      // The command writes its pid once it ignores SIGTERM, so the abort never races its start.
      let pid = 0;
      while (!(pid > 0)) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        try { pid = Number(readFileSync(pidFile, "utf8")); } catch { pid = 0; }
      }
      controller.abort("caller stopped");
      await expect(pull).rejects.toBe("caller stopped");
      expect(() => process.kill(pid, 0)).toThrow();
    });

    test("a command that cannot start still rejects with its spawn error", async () => {
      const pull = boundedStreamPull({ source: { kind: "command", command: join(baseDir, "no-such-binary"), args: [] }, maxBytes: 1024, timeoutMs: 1000 });
      await expectErrorCode(pull, "ENOENT");
    });

    test("a deadline on a command pull into a file rejects with the deadline's TimeoutError and leaves no file behind", async () => {
      const root = makeTempSubdir("pull-timeout-dest");
      const pull = boundedStreamPull({ source: hang, maxBytes: 1024, timeoutMs: 100, dest: { path: join(root, "out.bin"), root } });
      await expect(pull).rejects.toMatchObject({ name: "TimeoutError" });
      expect(readdirSync(root)).toEqual([]);
    });
  });
}

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectInstalledClients, isExecutableOnPath } from "../src/mcp-clients.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "lusor-mcp-clients-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("isExecutableOnPath", () => {
  test("matches case-insensitive Path and PathExt keys on win32", () => {
    const binDir = makeTempDir();
    const claudeCmd = join(binDir, "claude.cmd");
    writeFileSync(claudeCmd, "@echo off\r\n");

    const found = isExecutableOnPath("claude", { Path: binDir, PathExt: ".cmd;.exe" }, "win32");
    expect(found).toBe(claudeCmd);

    // POSIX lookups stay case-sensitive for PATH
    const posixMiss = isExecutableOnPath("claude", { Path: binDir }, "linux");
    expect(posixMiss).toBeUndefined();
  });

  test("strips surrounding double quotes from win32 PATH entries", () => {
    const firstDir = makeTempDir();
    const binDir = makeTempDir();
    const cursorExe = join(binDir, "cursor.EXE");
    writeFileSync(cursorExe, "");

    const found = isExecutableOnPath(
      "cursor",
      { Path: `"${firstDir}";"${binDir}"`, PATHEXT: ".EXE;.CMD" },
      "win32",
    );
    expect(found).toBe(cursorExe);
  });

  test("uses the platform parameter delimiter rather than the host delimiter", () => {
    const emptyDir = makeTempDir();
    const binDir = makeTempDir();
    const codexCmd = join(binDir, "codex.CMD");
    writeFileSync(codexCmd, "@echo off\r\n");

    // Semicolon-delimited PATH works when platform is win32 regardless of host OS
    expect(isExecutableOnPath("codex", { PATH: `${emptyDir};${binDir}` }, "win32")).toBe(codexCmd);
  });

  test("detectInstalledClients finds clients from cloned Windows env objects with Path", () => {
    const homeDir = makeTempDir();
    const binDir = makeTempDir();
    writeFileSync(join(binDir, "claude.cmd"), "@echo off\r\n");

    const detected = detectInstalledClients(
      homeDir,
      { Path: `"${binDir}"`, PathExt: ".CMD;.EXE" },
      "win32",
    );
    expect(detected).toEqual(["claude-code"]);
  });
});

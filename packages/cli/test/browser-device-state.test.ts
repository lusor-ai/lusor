import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../src/cli.ts");
const dir = mkdtempSync(join(tmpdir(), "lusor-browser-state-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function browser(adbState: string): { exitCode: number; error: string } {
  writeFileSync(join(dir, "adb"), `#!/bin/sh\nprintf 'List of devices attached\\nR3CN123456A\\t%s\\n' '${adbState}'\n`, { mode: 0o755 });
  const res = Bun.spawnSync(["bun", CLI, "browser", "--device", "R3CN123456A"], {
    cwd: dir,
    env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ""}` },
    timeout: 15_000,
  });
  return { exitCode: res.exitCode, error: (JSON.parse(res.stdout.toString()) as { error: string }).error };
}

describe("lusor browser with a phone adb cannot use", () => {
  test("points a no permissions phone to USB permissions, not to USB debugging", () => {
    const { exitCode, error } = browser("no permissions (user in plugdev group; are your udev rules wrong?); see [http://developer.android.com/tools/device.html]");
    expect(exitCode).toBe(2);
    expect(error).toStartWith("device_route_unavailable: device R3CN123456A is not ready (adb state: no permissions). ");
    expect(error).toContain("udev rules");
    expect(error).not.toContain("USB debugging");
  });

  test("keeps the authorization prompt advice for an unauthorized phone", () => {
    expect(browser("unauthorized").error).toContain("(adb state: unauthorized). Accept the debugging authorization prompt");
  });
});

describe("lusor browser local port validation", () => {
  test("rejects invalid local forwarding ports before contacting adb", () => {
    for (const port of ["0", "-1", "65536", "9222.5", "not-a-number"]) {
      const res = Bun.spawnSync(["bun", CLI, "browser", `--port=${port}`], {
        cwd: dir,
        env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ""}` },
        timeout: 15_000,
      });
      const body = JSON.parse(res.stdout.toString()) as { error: string };
      expect(res.exitCode).toBe(2);
      expect(body.error).toContain("--port must be an integer from 1 to 65535");
    }
  });

  test("rejects --port for Lusor Cloud browser mode", () => {
    const res = Bun.spawnSync(["bun", CLI, "browser", "--port", "9222", "--cloud"], {
      cwd: dir,
      env: { ...process.env },
      timeout: 15_000,
    });
    const body = JSON.parse(res.stdout.toString()) as { error: string };
    expect(res.exitCode).toBe(2);
    expect(body.error).toContain("--port is not an option");
  });
});

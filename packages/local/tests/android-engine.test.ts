import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StructuredNode } from "@lusor/format";
import {
  AndroidEngineDriver,
  androidEngineDexPath,
  androidEngineHumanizeEnabled,
  packageFromEngineNodes,
} from "../src/drivers/android-engine.js";
import { androidPermissionPromptTypeError } from "../src/device-driver.js";
import { createInteractEngine } from "../src/interact-engine.js";

const dir = mkdtempSync(join(tmpdir(), "lusor-android-engine-"));
const fakeDex = join(dir, "classes.dex");
writeFileSync(fakeDex, "dex\n035\0");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function makeNode(resource_id: string | null, text: string | null = null): StructuredNode {
  return {
    stable_id: "node_001",
    class_name: "android.widget.TextView",
    resource_id,
    text,
    content_desc: null,
    bounds: { left: 0, top: 0, right: 100, bottom: 40 },
    depth: 1,
    visibility_pct: 100,
    flags: {
      clickable: true,
      long_clickable: false,
      scrollable: false,
      checkable: false,
      enabled: true,
      focusable: true,
      focused: false,
    },
  };
}

const SAMPLE_NODES: StructuredNode[] = [
  makeNode("com.android.settings:id/search", "Search settings"),
  makeNode("com.android.settings:id/title", "Settings"),
  makeNode("com.android.systemui:id/status", null),
];

const FALLBACK_XML = [
  '<hierarchy rotation="0">',
  '<node index="0" text="Fallback" resource-id="com.example.fallback:id/label" class="android.widget.TextView" package="com.example.fallback" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][100,50]" />',
  "</hierarchy>",
].join("");

function makeFakeAdb(name: string, body: string): { bin: string; logPath: string } {
  const bin = join(dir, name);
  const logPath = join(dir, `${name}.log`);
  const script = [
    `#!${process.execPath}`,
    'import { appendFileSync } from "node:fs";',
    'import { createInterface } from "node:readline";',
    `const LOG = ${JSON.stringify(logPath)};`,
    `const NODES = ${JSON.stringify(SAMPLE_NODES)};`,
    `const FALLBACK_XML = ${JSON.stringify(FALLBACK_XML)};`,
    "const args = process.argv.slice(2);",
    'const log = (entry) => appendFileSync(LOG, `${JSON.stringify(entry)}\\n`);',
    body,
  ].join("\n");
  writeFileSync(bin, `${script}\n`, { mode: 0o755 });
  return { bin, logPath };
}

function readLog(logPath: string): Array<Record<string, unknown>> {
  return readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("packageFromEngineNodes", () => {
  test("picks the most common non-systemui resource-id package", () => {
    const nodes = [
      makeNode("com.android.settings:id/search"),
      makeNode("com.android.settings:id/title"),
      makeNode("com.android.systemui:id/status"),
      makeNode(null),
    ];
    expect(packageFromEngineNodes(nodes)).toBe("com.android.settings");
    expect(packageFromEngineNodes([makeNode(null)])).toBeUndefined();
  });

  test("falls back to com.android.systemui only when no app package is present", () => {
    expect(
      packageFromEngineNodes([
        makeNode("com.android.systemui:id/clock"),
        makeNode("com.android.systemui:id/battery"),
        makeNode("com.example.app:id/button"),
      ]),
    ).toBe("com.example.app");
    expect(
      packageFromEngineNodes([
        makeNode("android:id/content"),
        makeNode("com.android.systemui:id/clock"),
      ]),
    ).toBe("com.android.systemui");
  });
});

describe("androidEngineDexPath", () => {
  test("resolves an existing configured file and rejects missing paths or directories", () => {
    expect(androidEngineDexPath({ LUSOR_ANDROID_ENGINE_DEX: fakeDex })).toBe(fakeDex);
    expect(androidEngineDexPath({ LUSOR_ANDROID_ENGINE_DEX: "/definitely/missing/classes.dex" })).toBeUndefined();
    expect(androidEngineDexPath({ LUSOR_ANDROID_ENGINE_DEX: dir })).toBeUndefined();
  });
});

describe("AndroidEngineDriver", () => {
  test("uses LocalMain --serve --stdio NDJSON protocol, reuses warm daemon, and sends shutdown on close", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-serve-stdio",
      `
      log({ kind: "argv", args });
      if (args[2] === "push") {
        process.exit(0);
      }
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        let seq = 0;
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          log({ kind: "req", req });
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", seq, data: { mode: "daemon", transport: "stdio" } }) + "\\n");
            return;
          }
          if (req.op === "capture") {
            seq += 1;
            process.stdout.write(JSON.stringify({
              id: req.id,
              ok: true,
              op: "capture",
              seq,
              data: { seq, took_ms: 4, capture: { screen_dimensions: { width: 1080, height: 2400 }, nodes: NODES } },
            }) + "\\n");
            return;
          }
          if (req.op === "shutdown") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "shutdown", seq, data: { stopping: true } }) + "\\n");
            rl.close();
            process.exit(0);
          }
        });
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    try {
      const first = await driver.capture({ captureType: "get_ui_state" });
      expect(first.answered).toBe(true);
      if (!first.answered) throw new Error("expected answered capture");
      expect(first.reply.snapshot_id).toMatch(/^engine-/);
      expect(first.reply.package_name).toBe("com.android.settings");
      expect(first.reply.screen_dimensions).toBe("1080x2400");
      expect(first.reply.screen_width).toBe(1080);
      expect(first.reply.screen_height).toBe(2400);
      expect(first.reply.element_count).toBeGreaterThan(0);
      expect(first.reply.elements).toContain("Search settings");

      const second = await driver.capture({ captureType: "get_ui_state" });
      expect(second.answered).toBe(true);
      if (!second.answered) throw new Error("expected second answered capture");
      expect(second.reply.snapshot_id).toMatch(/^engine-/);
    } finally {
      await driver.close();
    }

    const entries = readLog(logPath);
    const argvs = entries.filter((e) => e.kind === "argv").map((e) => e.args as string[]);
    expect(argvs).toEqual([
      ["-s", "emulator-5554", "push", fakeDex, "/data/local/tmp/lusor-android-engine.dex"],
      [
        "-s",
        "emulator-5554",
        "shell",
        "CLASSPATH=/data/local/tmp/lusor-android-engine.dex /system/bin/app_process /system/bin com.lusor.agent.LocalMain --serve --stdio",
      ],
    ]);

    const reqs = entries.filter((e) => e.kind === "req").map((e) => e.req);
    expect(reqs).toEqual([
      { id: "1", op: "ping" },
      { id: "2", op: "capture" },
      { id: "3", op: "capture" },
      { id: "4", op: "shutdown" },
    ]);
  });

  test("supports legacy top-level capture replies", async () => {
    const { bin } = makeFakeAdb(
      "adb-legacy-capture",
      `
      if (args[2] === "push") process.exit(0);
      const rl = createInterface({ input: process.stdin });
      rl.on("line", (line) => {
        const req = JSON.parse(line);
        if (req.op === "ping") {
          process.stdout.write(JSON.stringify({ ok: true, op: "ping" }) + "\\n");
        } else if (req.op === "capture") {
          process.stdout.write(JSON.stringify({
            ok: true,
            op: "capture",
            capture: { screen_dimensions: { width: 720, height: 1280 }, nodes: NODES },
          }) + "\\n");
        } else if (req.op === "shutdown") {
          process.exit(0);
        }
      });
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    try {
      const out = await driver.capture({ captureType: "get_ui_state" });
      expect(out.answered).toBe(true);
      if (!out.answered) throw new Error("expected answered capture");
      expect(out.reply.snapshot_id).toMatch(/^engine-/);
      expect(out.reply.screen_dimensions).toBe("720x1280");
    } finally {
      await driver.close();
    }
  });

  test("uses trimmed top-level package_name when present, including Compose nodes with null resource_id", async () => {
    const composeNodes = [
      makeNode(null, "Network & internet"),
      makeNode(null, "Connected devices"),
    ];
    const { bin } = makeFakeAdb(
      "adb-top-level-package-name",
      `
      if (args[2] === "push") process.exit(0);
      const COMPOSE_NODES = ${JSON.stringify(composeNodes)};
      let seq = 0;
      const rl = createInterface({ input: process.stdin });
      rl.on("line", (line) => {
        const req = JSON.parse(line);
        if (req.op === "ping") {
          process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
        } else if (req.op === "capture") {
          seq += 1;
          const capture = seq === 1
            ? {
                package_name: "  com.android.settings \\t ",
                screen_dimensions: { width: 1080, height: 2400 },
                nodes: COMPOSE_NODES,
              }
            : {
                package_name: " com.example.compose ",
                screen_dimensions: { width: 1080, height: 2400 },
                nodes: NODES,
              };
          process.stdout.write(JSON.stringify({
            id: req.id,
            ok: true,
            op: "capture",
            seq,
            data: { seq, capture },
          }) + "\\n");
        } else if (req.op === "shutdown") {
          rl.close();
          process.exit(0);
        }
      });
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    try {
      const composeOut = await driver.capture({ captureType: "get_ui_state" });
      expect(composeOut.answered).toBe(true);
      if (!composeOut.answered) throw new Error("expected answered compose capture");
      expect(composeOut.reply.package_name).toBe("com.android.settings");

      const overrideOut = await driver.capture({ captureType: "get_ui_state" });
      expect(overrideOut.answered).toBe(true);
      if (!overrideOut.answered) throw new Error("expected answered override capture");
      expect(overrideOut.reply.package_name).toBe("com.example.compose");
    } finally {
      await driver.close();
    }
  });

  test("falls back to packageFromEngineNodes when top-level package_name is blank, missing, or non-string", async () => {
    const composeNodes = [makeNode(null, "Empty resource ids")];
    const { bin } = makeFakeAdb(
      "adb-package-name-fallback",
      `
      if (args[2] === "push") process.exit(0);
      const COMPOSE_NODES = ${JSON.stringify(composeNodes)};
      const cases = [
        { package_name: "   \\t\\n ", nodes: NODES },
        { package_name: "", nodes: NODES },
        { package_name: null, nodes: NODES },
        { package_name: 123, nodes: NODES },
        { nodes: NODES },
        { package_name: "   ", nodes: COMPOSE_NODES },
      ];
      let idx = 0;
      const rl = createInterface({ input: process.stdin });
      rl.on("line", (line) => {
        const req = JSON.parse(line);
        if (req.op === "ping") {
          process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
        } else if (req.op === "capture") {
          const item = cases[idx++];
          process.stdout.write(JSON.stringify({
            id: req.id,
            ok: true,
            op: "capture",
            seq: idx,
            data: {
              seq: idx,
              capture: {
                screen_dimensions: { width: 1080, height: 2400 },
                ...item,
              },
            },
          }) + "\\n");
        } else if (req.op === "shutdown") {
          rl.close();
          process.exit(0);
        }
      });
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    try {
      for (let i = 0; i < 5; i += 1) {
        const out = await driver.capture({ captureType: "get_ui_state" });
        expect(out.answered).toBe(true);
        if (!out.answered) throw new Error(`expected answered fallback capture ${i}`);
        expect(out.reply.package_name).toBe("com.android.settings");
      }

      const noneOut = await driver.capture({ captureType: "get_ui_state" });
      expect(noneOut.answered).toBe(true);
      if (!noneOut.answered) throw new Error("expected answered empty-package capture");
      expect(noneOut.reply.package_name).toBeUndefined();
    } finally {
      await driver.close();
    }
  });

  test("falls back to AdbDriver capture when DEX is absent or engine returns ok:false", async () => {
    const { bin } = makeFakeAdb(
      "adb-fallback",
      `
      if (args[2] === "push") process.exit(0);
      if (args[2] === "exec-out" && args[3] === "uiautomator") {
        process.stdout.write(FALLBACK_XML);
        process.exit(0);
      }
      if (args[2] === "shell" && args[3] === "wm" && args[4] === "size") {
        process.stdout.write("Physical size: 1080x2400\\n");
        process.exit(0);
      }
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
          } else if (req.op === "capture") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: false, op: "capture", error: "null root" }) + "\\n");
          } else if (req.op === "shutdown") {
            process.exit(0);
          }
        });
      }
      `,
    );

    const missingDexDriver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: join(dir, "does-not-exist.dex"),
    });
    const fromMissing = await missingDexDriver.capture({ captureType: "get_ui_state" });
    expect(fromMissing.answered).toBe(true);
    if (fromMissing.answered) {
      expect(fromMissing.reply.snapshot_id).toMatch(/^adb-/);
      expect(fromMissing.reply.package_name).toBe("com.example.fallback");
    }

    const errorEngineDriver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    try {
      const fromError = await errorEngineDriver.capture({ captureType: "get_ui_state" });
      expect(fromError.answered).toBe(true);
      if (fromError.answered) {
        expect(fromError.reply.snapshot_id).toMatch(/^adb-/);
        expect(fromError.reply.elements).toContain("Fallback");
      }
    } finally {
      await errorEngineDriver.close();
    }
  });

  test("aborts pushDex promptly when AbortSignal fires", async () => {
    const { bin } = makeFakeAdb(
      "adb-slow-push",
      `
      if (args[2] === "push") {
        setTimeout(() => process.exit(0), 10_000);
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: fakeDex,
      pushTimeoutMs: 10_000,
    });
    const controller = new AbortController();
    const reason = new Error("push-cancelled");
    const started = performance.now();
    setTimeout(() => controller.abort(reason), 40);

    await expect(driver.capture({ captureType: "get_ui_state" }, controller.signal)).rejects.toBe(reason);
    expect(performance.now() - started).toBeLessThan(2_000);
    await driver.close();
  });

  test("aborts in-flight capture promptly, resets engine, and recovers on next capture", async () => {
    const captureStartedFile = join(dir, "abort-capture-started.txt");
    const { bin, logPath } = makeFakeAdb(
      "adb-abort-capture",
      `
      if (args[2] === "push") process.exit(0);
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        const fs = await import("node:fs");
        const countFile = ${JSON.stringify(join(dir, "abort-capture-count.txt"))};
        const startedFile = ${JSON.stringify(captureStartedFile)};
        const run = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) + 1 : 1;
        fs.writeFileSync(countFile, String(run));
        log({ kind: "spawn", run });
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
            return;
          }
          if (req.op === "capture") {
            if (run === 1) {
              fs.writeFileSync(startedFile, "1");
              return;
            }
            process.stdout.write(JSON.stringify({
              id: req.id,
              ok: true,
              op: "capture",
              data: { capture: { screen_dimensions: { width: 1080, height: 2400 }, nodes: NODES } },
            }) + "\\n");
            return;
          }
          if (req.op === "shutdown") {
            process.exit(0);
          }
        });
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: fakeDex,
      requestTimeoutMs: 10_000,
    });
    try {
      const controller = new AbortController();
      const reason = new Error("capture-cancelled");
      const started = performance.now();
      const capturePromise = driver.capture({ captureType: "get_ui_state" }, controller.signal);
      const fs = await import("node:fs");
      const waitDeadline = Date.now() + 2_000;
      while (!fs.existsSync(captureStartedFile) && Date.now() < waitDeadline) {
        await new Promise((r) => setTimeout(r, 10));
      }
      controller.abort(reason);

      await expect(capturePromise).rejects.toBe(reason);
      expect(performance.now() - started).toBeLessThan(2_000);

      const recovered = await driver.capture({ captureType: "get_ui_state" });
      expect(recovered.answered).toBe(true);
      if (recovered.answered) {
        expect(recovered.reply.snapshot_id).toMatch(/^engine-/);
      }
    } finally {
      await driver.close();
    }

    const spawns = readLog(logPath).filter((e) => e.kind === "spawn").map((e) => e.run);
    expect(spawns).toEqual([1, 2]);
  });

  test("recovers after daemon crash or timeout instead of caching a dead process", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-recover",
      `
      if (args[2] === "push") process.exit(0);
      if (args[2] === "exec-out" && args[3] === "uiautomator") {
        process.stdout.write(FALLBACK_XML);
        process.exit(0);
      }
      if (args[2] === "shell" && args[3] === "wm" && args[4] === "size") {
        process.stdout.write("Physical size: 1080x2400\\n");
        process.exit(0);
      }
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        const fs = await import("node:fs");
        const countFile = ${JSON.stringify(join(dir, "recover-count.txt"))};
        const run = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) + 1 : 1;
        fs.writeFileSync(countFile, String(run));
        log({ kind: "spawn", run });
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
            return;
          }
          if (req.op === "capture") {
            if (run === 1) return;
            if (run === 2) process.exit(1);
            process.stdout.write(JSON.stringify({
              id: req.id,
              ok: true,
              op: "capture",
              data: { capture: { screen_dimensions: { width: 1080, height: 2400 }, nodes: NODES } },
            }) + "\\n");
            return;
          }
          if (req.op === "shutdown") {
            process.exit(0);
          }
        });
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: fakeDex,
      requestTimeoutMs: 120,
    });
    try {
      const timedOut = await driver.capture({ captureType: "get_ui_state" });
      expect(timedOut.answered).toBe(true);
      if (timedOut.answered) expect(timedOut.reply.snapshot_id).toMatch(/^adb-/);

      const crashed = await driver.capture({ captureType: "get_ui_state" });
      expect(crashed.answered).toBe(true);
      if (crashed.answered) expect(crashed.reply.snapshot_id).toMatch(/^adb-/);

      const recovered = await driver.capture({ captureType: "get_ui_state" });
      expect(recovered.answered).toBe(true);
      if (recovered.answered) expect(recovered.reply.snapshot_id).toMatch(/^engine-/);
    } finally {
      await driver.close();
    }

    const spawns = readLog(logPath).filter((e) => e.kind === "spawn").map((e) => e.run);
    expect(spawns).toEqual([1, 2, 3]);
  });

  test("rejects mismatched reply id, resets desynced engine, and falls back cleanly", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-id-mismatch",
      `
      if (args[2] === "push") process.exit(0);
      if (args[2] === "exec-out" && args[3] === "uiautomator") {
        process.stdout.write(FALLBACK_XML);
        process.exit(0);
      }
      if (args[2] === "shell" && args[3] === "wm" && args[4] === "size") {
        process.stdout.write("Physical size: 1080x2400\\n");
        process.exit(0);
      }
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        const fs = await import("node:fs");
        const countFile = ${JSON.stringify(join(dir, "id-mismatch-count.txt"))};
        const run = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) + 1 : 1;
        fs.writeFileSync(countFile, String(run));
        log({ kind: "spawn", run });
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
            return;
          }
          if (req.op === "capture") {
            const replyId = run === 1 ? "999" : req.id;
            process.stdout.write(JSON.stringify({
              id: replyId,
              ok: true,
              op: "capture",
              data: { capture: { screen_dimensions: { width: 1080, height: 2400 }, nodes: NODES } },
            }) + "\\n");
            return;
          }
          if (req.op === "shutdown") {
            process.exit(0);
          }
        });
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    try {
      const first = await driver.capture({ captureType: "get_ui_state" });
      expect(first.answered).toBe(true);
      if (first.answered) expect(first.reply.snapshot_id).toMatch(/^adb-/);

      const second = await driver.capture({ captureType: "get_ui_state" });
      expect(second.answered).toBe(true);
      if (second.answered) expect(second.reply.snapshot_id).toMatch(/^engine-/);
    } finally {
      await driver.close();
    }

    const spawns = readLog(logPath).filter((e) => e.kind === "spawn").map((e) => e.run);
    expect(spawns).toEqual([1, 2]);
  });
});

describe("androidEngineHumanizeEnabled", () => {
  test("recognizes 1, true, and on case-insensitively and defaults to false", () => {
    expect(androidEngineHumanizeEnabled({})).toBe(false);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "" })).toBe(false);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "0" })).toBe(false);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "false" })).toBe(false);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "off" })).toBe(false);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "1" })).toBe(true);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "true" })).toBe(true);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: " TRUE " })).toBe(true);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "on" })).toBe(true);
    expect(androidEngineHumanizeEnabled({ LUSOR_HUMANIZE: "ON" })).toBe(true);
  });
});

describe("AndroidEngineDriver humanize motion", () => {
  test("defaults humanize to false and keeps tap, swipe, and type on AdbDriver", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-humanize-default-off",
      `
      log({ kind: "argv", args });
      process.exit(0);
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, { dexPath: fakeDex });
    expect(driver.humanize).toBe(false);
    try {
      const tapped = await driver.dispatch({ verb: "tap", params: { x: 100, y: 200 } });
      expect(tapped).toEqual({
        answered: true,
        reply: { ok: true, verb: "tap", exit_code: 0, error: null },
      });
      const swiped = await driver.dispatch({
        verb: "swipe",
        params: { startX: 500, startY: 1600, endX: 500, endY: 400, durationMs: 320 },
      });
      expect(swiped).toEqual({
        answered: true,
        reply: { ok: true, verb: "swipe", exit_code: 0, error: null },
      });
      const typed = await driver.dispatch({ verb: "type", params: { text: "hello" } });
      expect(typed).toEqual({
        answered: true,
        reply: { ok: true, verb: "type", exit_code: 0, error: null },
      });
    } finally {
      await driver.close();
    }

    const argvs = readLog(logPath).map((e) => e.args as string[]);
    expect(argvs).toEqual([
      ["-s", "emulator-5554", "shell", "input", "tap", "100", "200"],
      ["-s", "emulator-5554", "shell", "input", "swipe", "500", "1600", "500", "400", "320"],
      ["-s", "emulator-5554", "shell", "input", "text", "hello"],
    ]);
  });

  test("routes tap, swipe, type, and secret type through warm LocalDaemon with humanize: true", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-humanize-on",
      `
      log({ kind: "argv", args });
      if (args[2] === "push") process.exit(0);
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        let seq = 0;
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          log({ kind: "req", req });
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", seq, data: { mode: "daemon" } }) + "\\n");
            return;
          }
          if (req.op === "tap") {
            seq += 1;
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "tap", seq, data: req.args }) + "\\n");
            return;
          }
          if (req.op === "swipe") {
            seq += 1;
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "swipe", seq, data: req.args }) + "\\n");
            return;
          }
          if (req.op === "type") {
            seq += 1;
            const len = String(req.args?.text ?? "").length;
            process.stdout.write(JSON.stringify({
              id: req.id,
              ok: true,
              op: "type",
              seq,
              data: { injected: len, expected: len, humanize: req.args?.humanize === true },
            }) + "\\n");
            return;
          }
          if (req.op === "shutdown") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "shutdown", seq, data: { stopping: true } }) + "\\n");
            rl.close();
            process.exit(0);
          }
        });
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: fakeDex,
      humanize: true,
    });
    expect(driver.humanize).toBe(true);
    try {
      const tapRes = await driver.dispatch({ verb: "tap", params: { x: 240, y: 610 } });
      expect(tapRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "tap", exit_code: 0, error: null, humanize: true },
      });

      const swipeRes = await driver.dispatch({
        verb: "swipe",
        params: { startX: 540, startY: 1800, endX: 540, endY: 500, durationMs: 350 },
      });
      expect(swipeRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "swipe", exit_code: 0, error: null, duration_ms: 350, humanize: true },
      });

      const typeRes = await driver.dispatch({
        verb: "type",
        params: { text: "hello world", clear: true },
      });
      expect(typeRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "type", exit_code: 0, error: null, humanize: true },
      });

      const secretFlagRes = await driver.dispatch({
        verb: "type",
        params: { text: "s3cr3t!", clear: false, secret: true },
      });
      expect(secretFlagRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "type", exit_code: 0, error: null, humanize: true },
      });

      const secretVerbRes = await driver.dispatch({
        verb: "type_secret",
        params: { text: "p@ss", target: { bounds: { left: 100, top: 200, right: 300, bottom: 260 } } },
      });
      expect(secretVerbRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "type_secret", exit_code: 0, error: null, humanize: true },
      });
    } finally {
      await driver.close();
    }

    const reqs = readLog(logPath).filter((e) => e.kind === "req").map((e) => e.req);
    expect(reqs).toEqual([
      { id: "1", op: "ping" },
      { id: "2", op: "tap", args: { x: 240, y: 610, humanize: true } },
      { id: "3", op: "swipe", args: { x1: 540, y1: 1800, x2: 540, y2: 500, duration_ms: 350, humanize: true } },
      { id: "4", op: "type", args: { text: "hello world", clear: true, secret: false, humanize: true } },
      { id: "5", op: "type", args: { text: "s3cr3t!", clear: false, secret: true, humanize: true } },
      { id: "6", op: "tap", args: { x: 200, y: 230, humanize: true } },
      { id: "7", op: "type", args: { text: "p@ss", clear: false, secret: true, humanize: true } },
      { id: "8", op: "shutdown" },
    ]);
  });

  test("omits humanize on tap with hold_ms or count > 1 and falls back cleanly on type > 750 chars", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-humanize-limits",
      `
      log({ kind: "argv", args });
      if (args[2] === "push") {
        process.exit(0);
      } else if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        let seq = 0;
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          log({ kind: "req", req });
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", seq, data: {} }) + "\\n");
            return;
          }
          if (req.op === "tap") {
            if (req.args?.humanize && ((req.args?.count ?? 1) > 1 || req.args?.hold_ms !== undefined)) {
              process.stdout.write(JSON.stringify({ id: req.id, ok: false, op: "tap", error: "invalid humanize combo" }) + "\\n");
              return;
            }
            seq += 1;
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "tap", seq, data: req.args }) + "\\n");
            return;
          }
          if (req.op === "type") {
            if (req.args?.humanize && String(req.args?.text ?? "").length > 750) {
              process.stdout.write(JSON.stringify({ id: req.id, ok: false, op: "type", error: "too long" }) + "\\n");
              return;
            }
            seq += 1;
            const len = String(req.args?.text ?? "").length;
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "type", seq, data: { injected: len, expected: len } }) + "\\n");
            return;
          }
          if (req.op === "shutdown") {
            rl.close();
            process.exit(0);
          }
        });
      } else if (args[2] === "shell" && args[3] === "getprop") {
        process.stdout.write("34\\n");
        process.exit(0);
      } else {
        process.exit(0);
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: fakeDex,
      humanize: true,
    });
    try {
      const longTap = await driver.dispatch({ verb: "tap", params: { x: 120, y: 340, hold_ms: 600 } });
      expect(longTap).toEqual({
        answered: true,
        reply: { ok: true, verb: "tap", exit_code: 0, error: null, hold_ms: 600 },
      });

      const doubleTap = await driver.dispatch({
        verb: "tap",
        params: { x: 120, y: 340, count: 2, interval_ms: 120 },
      });
      expect(doubleTap).toEqual({
        answered: true,
        reply: { ok: true, verb: "tap", exit_code: 0, error: null, count: 2 },
      });

      const exactMax = await driver.dispatch({ verb: "type", params: { text: "a".repeat(750) } });
      expect(exactMax).toEqual({
        answered: true,
        reply: { ok: true, verb: "type", exit_code: 0, error: null, humanize: true },
      });

      const overMax = await driver.dispatch({ verb: "type", params: { text: "b".repeat(751) } });
      expect(overMax).toEqual({
        answered: true,
        reply: { ok: true, verb: "type", exit_code: 0, error: null },
      });
    } finally {
      await driver.close();
    }

    const reqs = readLog(logPath).filter((e) => e.kind === "req").map((e) => e.req as Record<string, unknown>);
    expect(reqs).toEqual([
      { id: "1", op: "ping" },
      { id: "2", op: "tap", args: { x: 120, y: 340, hold_ms: 600 } },
      { id: "3", op: "tap", args: { x: 120, y: 340, count: 2, interval_ms: 120 } },
      { id: "4", op: "type", args: { text: "a".repeat(750), clear: false, secret: false, humanize: true } },
      { id: "5", op: "shutdown" },
    ]);
  });

  test("preserves bare untargeted permission-prompt guard on type when humanize is true", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-humanize-perm-guard",
      `
      log({ kind: "argv", args });
      if (args[2] === "shell" && args[3]?.includes("dumpsys activity activities")) {
        process.stdout.write("topResumedActivity=ActivityRecord{1 u0 com.google.android.permissioncontroller/.permission.ui.GrantPermissionsActivity t1}\\n");
        process.exit(0);
      }
      if (args[2] === "push") process.exit(0);
      if (args[2] === "shell" && args[3]?.includes("--serve --stdio")) {
        const rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          const req = JSON.parse(line);
          log({ kind: "req", req });
          if (req.op === "ping") {
            process.stdout.write(JSON.stringify({ id: req.id, ok: true, op: "ping", data: {} }) + "\\n");
          } else if (req.op === "shutdown") {
            rl.close();
            process.exit(0);
          }
        });
      }
      `,
    );

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: fakeDex,
      humanize: true,
    });
    try {
      expect(await driver.guardUntargetedType()).toEqual({
        ok: false,
        error: androidPermissionPromptTypeError("com.google.android.permissioncontroller"),
      });

      const engine = createInteractEngine({
        platform: "android",
        foregroundApp: (sig) => driver.foregroundApp(sig),
        dispatch: async (req, sig) => {
          const out = await driver.dispatch({ verb: req.verb, params: req.params }, sig);
          if (!out.answered) return { ok: false, error: out.error };
          return { ok: out.reply.ok === true, error: out.reply.error ?? undefined };
        },
        readScreen: async () => ({
          text: "",
          tree: "",
          els: [],
          size: { width: 1080, height: 2400 },
          source: "tree",
        }),
      });

      const refused = await engine.fill({ text: "should not type" });
      expect(refused.ok).toBe(false);
      expect(refused.error).toBe(androidPermissionPromptTypeError("com.google.android.permissioncontroller"));
    } finally {
      await driver.close();
    }

    const reqs = readLog(logPath).filter((e) => e.kind === "req");
    expect(reqs).toEqual([]);
  });

  test("falls back cleanly to AdbDriver with a single warn when engine is unavailable", async () => {
    const { bin, logPath } = makeFakeAdb(
      "adb-humanize-fallback",
      `
      log({ kind: "argv", args });
      process.exit(0);
      `,
    );

    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };

    const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
      dexPath: join(dir, "missing-humanize.dex"),
      humanize: true,
    });
    try {
      const tapRes = await driver.dispatch({ verb: "tap", params: { x: 50, y: 60 } });
      expect(tapRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "tap", exit_code: 0, error: null },
      });

      const swipeRes = await driver.dispatch({
        verb: "swipe",
        params: { startX: 10, startY: 20, endX: 30, endY: 40, durationMs: 250 },
      });
      expect(swipeRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "swipe", exit_code: 0, error: null },
      });

      const typeRes = await driver.dispatch({ verb: "type", params: { text: "fallback" } });
      expect(typeRes).toEqual({
        answered: true,
        reply: { ok: true, verb: "type", exit_code: 0, error: null },
      });
    } finally {
      console.warn = origWarn;
      await driver.close();
    }

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("[android-engine]");
    const argvs = readLog(logPath).map((e) => e.args as string[]);
    expect(argvs).toEqual([
      ["-s", "emulator-5554", "shell", "input", "tap", "50", "60"],
      ["-s", "emulator-5554", "shell", "input", "swipe", "10", "20", "30", "40", "250"],
      ["-s", "emulator-5554", "shell", "input", "text", "fallback"],
    ]);
  });

  test.each([true, false])(
    "refuses tab characters upfront with zero engine or adb commands when humanize is %s",
    async (humanize) => {
      const { bin, logPath } = makeFakeAdb(
        `adb-tab-refusal-${humanize}`,
        `
        log({ kind: "argv", args });
        process.exit(0);
        `,
      );
      const driver = new AndroidEngineDriver("emulator-5554", dir, bin, {
        dexPath: fakeDex,
        humanize,
      });
      const target = { bounds: { left: 100, top: 200, right: 300, bottom: 260 } };
      const cases: Array<{ verb: "type" | "type_secret"; params: Record<string, unknown> }> = [
        { verb: "type", params: { text: "a\tb c", clear: true, target } },
        { verb: "type", params: { text: "longer_than_twelve\tchars", clear: false, append_at_end: true, target } },
        { verb: "type", params: { text: "caf\u00e9\tlatte", humanize: false } },
        { verb: "type_secret", params: { text: "secret_verb\t123456", clear: true, target } },
      ];
      try {
        for (const { verb, params } of cases) {
          const out = await driver.dispatch({ verb, params });
          expect(out).toEqual({
            answered: true,
            reply: {
              ok: false,
              verb,
              exit_code: 1,
              error: `${verb}: text may not contain tab characters (\\t) because Tab moves focus out of the field; use key/press "tab" instead`,
            },
          });
        }
      } finally {
        await driver.close();
      }
      expect(existsSync(logPath)).toBe(false);
    },
  );
});

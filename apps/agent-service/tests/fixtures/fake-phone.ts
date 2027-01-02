import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

const AGENT_SERVICE_DIR = resolve(import.meta.dir, "../..");
const SERIAL = "fake-phone-1";
const XML = '<hierarchy rotation="0"><node index="0" text="Wi-Fi" resource-id="" class="android.widget.TextView" ' +
  'package="com.android.settings" content-desc="" clickable="true" enabled="true" bounds="[48,400][1032,520]"/></hierarchy>';

// Runs in its own session, so a signal to the host's processes does not reach it. Only SIGINT makes it write the index
// that makes the MP4 playable, and that takes a moment.
const RECORDER = `
import { appendFileSync, writeFileSync } from "node:fs";
const [file, log, finalizeMs] = process.argv.slice(2);
const box = (type, body = Buffer.alloc(0)) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, "ascii");
  return Buffer.concat([head, body]);
};
const ftyp = box("ftyp", Buffer.from("isom\\0\\0\\0\\0"));
writeFileSync(file, ftyp);
const note = (line) => appendFileSync(log, line + "\\n");
process.on("SIGINT", () => setTimeout(() => {
  writeFileSync(file, Buffer.concat([ftyp, box("mdat", Buffer.alloc(64)), box("moov", Buffer.alloc(32))]));
  note("PHONE recording finalized");
  process.exit(0);
}, Number(finalizeMs)));
note("PHONE recording started");
setTimeout(() => process.exit(0), 15_000);
`;

// The host's adb client for a recording: prints the phone's pid and ends when the phone's process does.
const RECORD_CLIENT = `
import { spawn } from "node:child_process";
const phone = spawn(process.execPath, process.argv.slice(2), { detached: true, stdio: "ignore" });
console.log(phone.pid);
phone.on("exit", () => process.exit(0));
`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface FakePhone {
  dir: string;
  env: Record<string, string>;
  log(): string[];
  /** Waits until a line of the log contains `text`. */
  until(text: string, timeoutMs?: number): Promise<void>;
}

/** An `adb` for PATH that answers as one Android phone and logs each command it is given. */
export function fakePhone(dir: string, options: { finalizeMs?: number; swipeSeconds?: number; removeFails?: boolean; finalizeNever?: boolean } = {}): FakePhone {
  const bin = join(dir, "bin");
  const files = join(dir, "phone");
  const logPath = join(dir, "adb.log");
  mkdirSync(bin, { recursive: true });
  mkdirSync(files, { recursive: true });
  writeFileSync(join(dir, "recorder.mjs"), options.finalizeNever ? RECORDER.replace('process.on("SIGINT", () =>', 'process.on("SIGINT", () => false &&') : RECORDER);
  writeFileSync(join(dir, "record-client.mjs"), RECORD_CLIENT);
  writeFileSync(join(dir, "screen.xml"), XML);
  writeFileSync(logPath, "");
  writeFileSync(join(bin, "adb"), `#!/bin/sh
if [ "$1" = "devices" ]; then printf 'List of devices attached\\n${SERIAL}\\tdevice\\n'; exit 0; fi
shift 2
echo "$*" | cut -c1-160 >> '${logPath}'
for last; do :; done
file='${files}'/$(basename "$last")
case "$*" in
  *screenrecord*) exec '${process.execPath}' '${join(dir, "record-client.mjs")}' '${join(dir, "recorder.mjs")}' "$file" '${logPath}' ${options.finalizeMs ?? 300} ;;
  "shell kill -INT "*) kill -INT "$last" ;;
  "exec-out cat /data/"*) cat "$file" ;;
  "shell rm -f /data/"*) ${options.removeFails ? "echo 'rm: read-only' >&2; exit 1" : 'rm -f "$file"'} ;;
  "exec-out uiautomator dump"*) cat '${join(dir, "screen.xml")}' ;;
  "shell wm size"*) echo 'Physical size: 1080x2400' ;;
  "shell input swipe"*) exec sleep ${options.swipeSeconds ?? 0} ;;
  "shell getprop ro.build.version.sdk") echo 35 ;;
  "shell dumpsys window policy") echo 'mAwake=true mScreenOnFully=true isKeyguardShowing=false' ;;
esac
`, { mode: 0o755 });
  const log = () => readFileSync(logPath, "utf8").split("\n").filter(Boolean);
  return {
    dir,
    env: { PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, LUSOR_WDA_URL: "", LUSOR_ANDROID_ENGINE: "", LUSOR_HUMANIZE: "" },
    log,
    async until(text, timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      while (!log().some((line) => line.includes(text))) {
        if (Date.now() > deadline) throw new Error(`the phone never saw "${text}":\n${log().join("\n")}`);
        await Bun.sleep(20);
      }
    },
  };
}

/** Starts the real `lusor-local` entry point in its own process group, as a shell starts a foreground command. */
export function startLusorLocal(phone: FakePhone, argv: string[], env: Record<string, string> = {}, preload?: string) {
  const artifacts = join(phone.dir, "artifacts");
  const child = Bun.spawn([process.execPath, "run", ...(preload ? ["--preload", preload] : []), "src/lusor-local.ts", ...argv,
    "--device", SERIAL, "--artifacts", artifacts], {
    cwd: AGENT_SERVICE_DIR, env: { ...process.env, ...phone.env, ...env }, stdout: "pipe", stderr: "pipe", detached: true,
  });
  const stdout = new Response(child.stdout).text();
  const stderr = new Response(child.stderr).text();
  return {
    pid: child.pid,
    artifacts,
    /** Ctrl-C in a terminal: every process of the foreground group gets the signal. */
    ctrlC: () => process.kill(-child.pid, "SIGINT"),
    kill: (signal: NodeJS.Signals) => child.kill(signal),
    async ended(timeoutMs = 15_000) {
      const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
      await child.exited;
      clearTimeout(timer);
      const text = await stdout;
      let body: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = JSON.parse(text);
        if (isRecord(parsed)) body = parsed;
      } catch {}
      return { exitCode: child.exitCode, signal: child.signalCode, body, stdout: text, stderr: await stderr };
    },
  };
}

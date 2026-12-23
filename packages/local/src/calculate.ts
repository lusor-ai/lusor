import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import type { CodemodeResult } from "@earendil-works/pi-codemode";
import type { DeviceClock } from "@lusor/format";
import { createWorkerAdmission, type WorkerAdmission } from "./worker-admission.js";


const CALC_TIMEOUT_MS = 3_000;
const CALC_MEMORY_BYTES = 64 * 1024 * 1024;
const CALC_MAX_CHARS = 4_000;
const NO_CLOCK = "the device clock is unknown: give the date explicitly, e.g. new Date('2023-10-15')";
const NO_CLOCK_PROBES = [Date.UTC(2001, 0, 1), Date.UTC(2024, 1, 29, 13, 37, 42, 123), Date.UTC(2037, 6, 15, 23, 59, 59, 999)] as const;
const CALC_BUSY = "Error: calculate is busy: one at a time (wait for the running calculation's result)";
const CALC_STOPPING = "Error: calculate is still stopping a previous run: try again shortly";
const CALC_WORKER_BOUND = 2 * NO_CLOCK_PROBES.length;

const CALCULATE_EXAMPLE = "const secs = { 'Rising Sun': 84, 'Moments': 282, 'Bright Lights': 134 }; " +
  "return { total: sum(Object.values(secs)), days: daysBetween('2026-10-01', '2026-12-25') }";
const CALCULATE_EXAMPLE_ANSWER = '{"total":500,"days":85}';

export const CALCULATE_DESCRIPTION =
  "Run a short JavaScript script for arithmetic, counting, unit conversion and date math, and get its value back. " +
  "Use it instead of working numbers or dates out in your head. No device, network or other tools: write the numbers " +
  "you read into the script. Also use it to manipulate already-observed text deterministically: " +
  "`return [\"A\\nB\", \"C\"].join(\"\\n\")` returns three lines, shown as \"A\\nB\\nC\" in JSON notation. " +
  "It cannot read the device or decide missing content. JS `.length` counts UTF-16 code units, not UTF-8 bytes. " +
  "The script is an async function body, and the answer is what it `return`s (a string as " +
  "it is, anything else as JSON); a last expression without `return` gives no answer. `text()` or `console.log()` add lines " +
  `before it. Example: \`${CALCULATE_EXAMPLE}\` gives ${CALCULATE_EXAMPLE_ANSWER}. ` +
  "Pass `progress` as on every tool call, with `next` directly in the cursor: progress: { cursor: { next: \"<your next step>\" } }. " +
  "Dates are the device's local wall time (its clock and zone, not the server's): `new Date()` is the device's now and " +
  "toISOString() still ends in Z and getTimezoneOffset() is 0: ignore both. Preloaded: `today` ('YYYY-MM-DD'), `TZ`, `UTC_OFFSET_MINUTES`, " +
  "`ymd(d)` ('YYYY-MM-DD'), `addDays(d, n)` ('YYYY-MM-DD'), `weekday(d)` ('Tuesday'), `daysBetween(a, b)` (b minus a, " +
  "in days), `sum(numbers)`; `d` is a 'YYYY-MM-DD' string or a Date. Example: `return [addDays(today, 6), weekday(addDays(today, 6))]`. " +
  `Limits: ${CALC_TIMEOUT_MS / 1000} s, ${CALC_MEMORY_BYTES / 1024 / 1024} MB, ${CALC_MAX_CHARS} characters of result.`;

function deviceWallMs(c: DeviceClock, readAtMs: number, nowMs: number): number {
  return c.epoch_ms + c.utc_offset_minutes * 60_000 + Math.max(0, nowMs - readAtMs);
}

function calculatePrelude(c: DeviceClock | undefined): string {
  const head = c
    ? `const TZ=${JSON.stringify(c.tz)},UTC_OFFSET_MINUTES=${c.utc_offset_minutes};`
    : `const no=()=>{throw new Error(${JSON.stringify(NO_CLOCK)})};const TZ=undefined,UTC_OFFSET_MINUTES=undefined;`;
  return head +
    `const __day=(x)=>{${c ? "" : "if(x===undefined)no();"}const d=x instanceof Date?new Date(x.getTime()):new Date(typeof x==="string"&&/^\\d{4}-\\d{2}-\\d{2}$/.test(x)?x+"T00:00:00Z":x);` +
    `if(isNaN(d.getTime()))throw new Error("not a date: "+String(x));return d};` +
    `const __pad=(n)=>String(n).padStart(2,"0");` +
    `const ymd=(x)=>{const d=__day(x);return d.getUTCFullYear()+"-"+__pad(d.getUTCMonth()+1)+"-"+__pad(d.getUTCDate())};` +
    `const addDays=(x,n)=>{const d=__day(x);d.setUTCDate(d.getUTCDate()+Number(n));return ymd(d)};` +
    `const weekday=(x)=>["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][__day(x).getUTCDay()];` +
    `const daysBetween=(a,b)=>Math.round((__day(ymd(b)).getTime()-__day(ymd(a)).getTime())/864e5);` +
    `const sum=(xs)=>Array.from(xs).reduce((s,v)=>s+Number(v),0);` +
    `const today=${c ? "ymd(new Date())" : "undefined"};{\n`;
}

const PAIRS = [["{", "}"], ["(", ")"], ["[", "]"]] as const;

// A `/` after one of these (or a keyword such as `return`) starts a regex literal; after a value it is a division.
const REGEX_AFTER_CHAR = /[(,=:[!&|?{;+\-*%<>~^]/;
const REGEX_AFTER_WORD = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/;

function regexCanStart(code: string, at: number): boolean {
  let j = at - 1;
  while (j >= 0 && /\s/.test(code[j]!)) j--;
  if (j < 0) return true;
  return REGEX_AFTER_CHAR.test(code[j]!) || REGEX_AFTER_WORD.test(code.slice(Math.max(0, j - 10), j + 1));
}

function bracketHint(code: string): string {
  const n: Record<string, number> = {};
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!;
    if (ch === "/" && code[i + 1] === "/") { while (i < code.length && code[i] !== "\n") i++; continue; }
    if (ch === "/" && code[i + 1] === "*") { const e = code.indexOf("*/", i + 2); i = e < 0 ? code.length : e + 1; continue; }
    if (ch === "/" && regexCanStart(code, i)) {
      // Skip the regex body, including a `/` or bracket inside a character class, so `/[(]/` is not counted.
      let inClass = false;
      for (i++; i < code.length && code[i] !== "\n"; i++) {
        const c = code[i]!;
        if (c === "\\") i++;
        else if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      for (i++; i < code.length && code[i] !== ch; i++) if (code[i] === "\\") i++;
      continue;
    }
    n[ch] = (n[ch] ?? 0) + 1;
  }
  const off = PAIRS.map(([o, c]) => [o, c, (n[c] ?? 0) - (n[o] ?? 0)] as const).filter(([, , d]) => d !== 0);
  if (!off.length) return "";
  return ` The script has ${off.map(([o, c, d]) => (d > 0 ? `${d} more '${c}' than '${o}'` : `${-d} more '${o}' than '${c}'`)).join(" and ")
  }: pair them up and call again.`;
}

/** The model-facing text of one run: its output lines, then the returned value; errors short and without a stack. */
function formatCalculation(r: CodemodeResult): { ok: boolean; text: string } {
  const lines = r.output.map((o) => (o.type === "text" ? o.text : "(images are not supported)"));
  if (r.ok) {
    if (r.value !== undefined) lines.push(typeof r.value === "string" ? r.value : JSON.stringify(r.value) ?? String(r.value));
    if (!lines.length) lines.push("(no value: `return` the answer)");
  } else {
    const e = r.error;
    lines.push(e.kind === "timeout" ? `Error: the script ran past ${CALC_TIMEOUT_MS / 1000} s and was stopped`
      : e.kind === "script" ? `${e.name ?? "Error"}: ${e.message}`
      : e.kind === "aborted" ? "Error: the calculation was cancelled"
      : "Error: the calculator could not run the script");
  }
  const text = lines.join("\n");
  if (text.length <= CALC_MAX_CHARS) return { ok: r.ok, text };
  const mark = `\n(result cut at ${CALC_MAX_CHARS} characters)`;
  return { ok: r.ok, text: `${text.slice(0, CALC_MAX_CHARS - mark.length)}${mark}` };
}

export function createCalculator(opts: { now?: () => number; admission?: WorkerAdmission } = {}) {
  const now = opts.now ?? Date.now;
  const admit = opts.admission ?? createWorkerAdmission(CALC_WORKER_BOUND);
  let busy = false;
  const runAt = (sandbox: CodemodeSandbox, code: string, clock: DeviceClock | undefined, startedAt: number, signal?: AbortSignal) =>
    sandbox.start(`${calculatePrelude(clock)}${code}\n}`, {
      startedAt, seed: 1, signal, timeoutMs: CALC_TIMEOUT_MS,
      onCall: () => {  },
    }).result;
  const same = (a: CodemodeResult, b: CodemodeResult) =>
    JSON.stringify([a.ok, a.ok ? a.value : a.error, a.output]) === JSON.stringify([b.ok, b.ok ? b.value : b.error, b.output]);
  return {
    async run(code: string, clock: DeviceClock | undefined, readAtMs: number | undefined, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
      if (busy) return { ok: false, text: CALC_BUSY };
      if (!admit.hasRoom(clock ? 1 : NO_CLOCK_PROBES.length)) return { ok: false, text: CALC_STOPPING };
      busy = true;
      const sandbox = new CodemodeSandbox({ tools: [], globals: [], timeoutMs: CALC_TIMEOUT_MS, memoryLimitBytes: CALC_MEMORY_BYTES,
        acquireWorker: admit.acquireWorker });
      const hinted = (r: { ok: boolean; text: string }) => {
        const hint = !r.ok && r.text.startsWith("SyntaxError") ? bracketHint(code) : "";
        return hint ? { ok: false, text: `${r.text.replace(/\.?$/, ".")}${hint}` } : r;
      };
      try {
        if (clock) { const t = now(); return hinted(formatCalculation(await runAt(sandbox, code, clock, deviceWallMs(clock, readAtMs ?? t, t), signal))); }
        const rs = await Promise.all(NO_CLOCK_PROBES.map((t) => runAt(sandbox, code, undefined, t, signal)));
        const failed = rs.find((r) => !r.ok && r.error.kind !== "script");
        if (failed) return formatCalculation(failed);
        return rs.every((r) => same(r, rs[0]!)) ? hinted(formatCalculation(rs[0]!)) : { ok: false, text: `Error: ${NO_CLOCK}` };
      } finally {
        await sandbox.close();
        busy = false;
      }
    },
  };
}
